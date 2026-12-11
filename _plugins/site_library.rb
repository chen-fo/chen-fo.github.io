require 'json'
require 'fileutils'
require 'nokogiri'
require 'uri'

# Build from published HTML so Liquid includes, Markdown, and collections are
# indexed as readers see them. Never fetch external links or read source drafts.
module SiteLibrary
  EXCLUDED = [
    'script', 'style', 'template', 'noscript', 'svg', 'nav', 'footer',
    'form', 'dialog', 'button', '[hidden]', '[aria-hidden="true"]', '.sr-only',
    '#site-assistant', '.site-header', '#day-lab-community', '#recipe-likes',
    '.day-lab-engagement', '.day-lab-views',
    '.pagination', '.post-tags', '.tag-list', '.related-posts'
  ].join(', ').freeze
  BLOCKS = %w[article section div p li br dt dd blockquote pre tr td th figcaption summary].freeze

  class Reader
    def initialize(site, path, title)
      @dest = File.realpath(site.dest)
      @baseurl = site.config['baseurl'].to_s
      @url = URI.join(site.config.fetch('url'), URI::DEFAULT_PARSER.escape(@baseurl + path, /[^\x21-\x7e]/))
      @heading = title
      @sections = []
      @text = +''
    end

    def sections(root)
      root.css(EXCLUDED).remove
      visit(root)
      flush
      @sections
    end

    private

    def visit(node)
      if node.text?
        @text << node.text
        return
      end
      return unless node.element?
      if node.name.match?(/\Ah[1-6]\z/)
        flush
        @heading = node.text.split.join(' ')
        @anchor = node['id']
        @saw_heading = true
        node.css('a[href]').each { |link| append_link(link) }
      elsif node.name == 'track'
        @text << "\n" << captions(node) << "\n"
      elsif node.name == 'img'
        @text << ' ' << node['alt'].to_s << ' '
      else
        block = BLOCKS.include?(node.name)
        @text << "\n" if block
        @text << node['aria-label'] << "\n" if %w[video audio].include?(node.name) && node['aria-label']
        node.children.each { |child| visit(child) }
        append_link(node) if node.name == 'a'
        @text << "\n" if block
      end
    end

    def append_link(link)
      href = link['href'].to_s.strip
      return if href.empty? || href == '#' || href.match?(/[\\\x00-\x1f]/)
      url = URI.join(@url.to_s, URI::DEFAULT_PARSER.escape(href, /[^\x21-\x7e]/))
      return unless url.is_a?(URI::HTTP) && url.host && !url.userinfo
      return if url.path.match?(%r{\A/(?:auth|oauth2?|login|logout|sign[-_]?in|sign[-_]?out|admin|session)(?:/|$)}i)
      params = URI::DEFAULT_PARSER.unescape([url.query, url.fragment].compact.join('&'))
      return if params.match?(/(?:\A|[?&#;])(?:code|(?:access_|refresh_)?token|session(?:_id)?|api[_-]?key|password|secret|sig(?:nature)?|x-amz-signature)=/i)

      label = link.text.strip
      if label.empty?
        alt = link.at_css('img[alt]')&.[]('alt').to_s.strip
        label = [alt, link['aria-label'], link['title']].find { |value| !value.to_s.strip.empty? }
        return unless label
        @text << ' ' << label.strip if alt.empty?
      end
      @text << " (#{url}) " unless label == url.to_s
    rescue URI::Error, ArgumentError
      nil
    end

    # Read WebVTT from the build output only, and only when a page embeds it.
    def captions(track)
      return '' unless %w[captions subtitles].include?(track['kind'].to_s.downcase) && track['src']
      url = URI.join(@url.to_s, URI::DEFAULT_PARSER.escape(track['src'], /[^\x21-\x7e]/))
      return '' unless [url.scheme, url.host, url.port] == [@url.scheme, @url.host, @url.port]
      path = URI::DEFAULT_PARSER.unescape(url.path)
      return '' unless path.start_with?(@baseurl + '/') && File.extname(path).downcase == '.vtt'
      file = File.join(@dest, path.delete_prefix(@baseurl + '/'))
      return '' unless File.file?(file) && File.realpath(file).start_with?(@dest + '/')
      File.read(file, encoding: 'bom|utf-8').split(/\r?\n[ \t]*\r?\n/).map do |block|
        lines = block.lines.map(&:strip)
        next if lines.first.to_s.match?(/\A(?:NOTE(?:\s|$)|STYLE$|REGION$)/)
        timing = lines.index { |line| line.match?(/\A\d[\d:.]*\s+-->\s+\d/) }
        Nokogiri::HTML.fragment(lines.drop(timing + 1).join(' ')).text if timing
      end.compact.join("\n")
    rescue URI::Error, ArgumentError, Errno::ENOENT
      ''
    end

    def flush
      lines = @text.lines.map { |line| line.split.join(' ') }.reject(&:empty?)
      @text = +''
      if lines.empty?
        add_passage(@heading) if @saw_heading && !@heading.empty?
        return
      end
      # Keep complete chapters, including long paragraphs, in individually searchable passages.
      passage = +''
      lines.each do |line|
        line.scan(/.{1,1200}(?:\s+|$)|.{1,1200}/m).each do |part|
          if !passage.empty? && passage.size + part.size + 1 > 1200
            add_passage(passage)
            passage = +''
          end
          passage << "\n" unless passage.empty?
          passage << part.strip
        end
      end
      add_passage(passage) unless passage.empty?
    end

    def add_passage(text)
      section = {heading: @heading, text: text}
      section[:anchor] = @anchor unless @anchor.to_s.empty?
      @sections << section
    end
  end

  def self.playlists(data, path)
    Array(data).each_with_index.map do |list, index|
      id = list['id'] || "list-#{index + 1}"
      tracks = Array(list['tracks']).each_with_index.map do |track, i|
        track.slice('title', 'artist', 'artist_url', 'url').merge(
          'id' => track['id'] || "#{id}-track-#{i + 1}", 'zh' => (track['zh'] || {}).slice('artist', 'artist_url')
        )
      end
      list.slice('title', 'description').merge(
        'id' => id, 'path' => path, 'tracks' => tracks, 'zh' => (list['zh'] || {}).slice('title', 'description')
      )
    end
  end

  def self.write(site)
    documents = {}
    lists = []
    dest = File.realpath(site.dest)
    site.each_site_file do |entry|
      data = entry.data
      next if data['assistant_index'] == false || data['published'] == false || data['draft'] || data['redirect']
      next if entry.respond_to?(:draft?) && entry.draft?
      file = entry.destination(site.dest)
      next unless File.extname(file).downcase == '.html' && File.file?(file) && File.realpath(file).start_with?(dest + '/')
      path = file.delete_prefix(site.dest).sub(%r{/index\.html\z}, '/')
      next if documents.key?(path) || path == '/404.html'
      html = Nokogiri::HTML.parse(File.read(file, encoding: 'UTF-8'))
      next if html.css('meta[name="robots"]').any? { |meta| meta['content'].to_s.match?(/\b(?:noindex|none)\b/i) }
      next if html.css('meta[http-equiv]').any? { |meta| meta['http-equiv'].casecmp('refresh').zero? }
      root = html.at_css('main') || html.at_css('.post') || html.at_css('article') || html.at_css('body')
      next unless root
      title = data['title'].to_s.strip
      title = html.at_css('title')&.text.to_s.split('|').first.to_s.strip if title.empty?
      sections = Reader.new(site, path, title).sections(root)
      next if sections.empty?
      documents[path] = {path: path, title: title, sections: sections}
      lists.concat(playlists(data['playlists'], path))
    end

    file = File.join(site.dest, 'assets', 'data', 'site-library.json')
    FileUtils.mkdir_p(File.dirname(file))
    File.write(file, JSON.generate(documents: documents.values.sort_by { |doc| doc[:path] }, playlists: lists))
  end
end

Jekyll::Hooks.register(:site, :post_write) { |site| SiteLibrary.write(site) }
