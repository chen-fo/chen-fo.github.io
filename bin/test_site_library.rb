require 'minitest/autorun'
require 'tmpdir'

# Exercise the same post-write hook used by Jekyll against finished HTML.
module Jekyll
  module Hooks
    def self.register(scope, hook, &block)
      raise 'Expected a site post-write hook' unless [scope, hook] == [:site, :post_write]
      @write = block
    end

    def self.build(site)
      @write.call(site)
    end
  end
end

require_relative '../_plugins/site_library'

class SiteLibraryTest < Minitest::Test
  Page = Struct.new(:file, :data) do
    def destination(dest)
      File.join(dest, file)
    end
  end

  Site = Struct.new(:dest, :config, :entries) do
    def each_site_file(&block)
      entries.each(&block)
    end
  end

  def setup
    @site = Site.new(Dir.mktmpdir, {'url' => 'https://example.org', 'baseurl' => '/profile'}, [])
  end

  def teardown
    FileUtils.remove_entry(@site.dest)
  end

  def publish(path, html, metadata = {})
    entry = Page.new(path, metadata)
    file = entry.destination(@site.dest)
    FileUtils.mkdir_p(File.dirname(file))
    File.write(file, html)
    @site.entries << entry
  end

  def build
    Jekyll::Hooks.build(@site)
    JSON.parse(File.read(File.join(@site.dest, 'assets/data/site-library.json')))
  end

  def test_reads_complete_published_sections_and_local_captions
    publish('research/index.html', <<~HTML, {'title' => 'Research'})
      <main><nav>Menu</nav><aside id="site-assistant">Assistant controls</aside>
      <h2 id="trials">Tests</h2><figure><video aria-label="Pick and place">
      <track kind="captions" src="../assets/trial.vtt"><track kind="captions" src="https://other.invalid/trial.vtt"></video>
      <figcaption>One grasp succeeded.</figcaption></figure>
      <p hidden>Hidden draft</p><p>#{'模型' * 2400}末段</p></main>
    HTML
    publish('assets/trial.vtt', "WEBVTT\n\n1\n00:00.000 --> 00:02.000\nThe left gripper closes.\n")
    publish('future/index.html', '<article>Unpublished</article>', {'published' => false})
    publish('cv/index.html', '<article>Albert Einstein</article>', {'assistant_index' => false})
    publish('blog/非链接/index.html', '<article>Actual post body</article>', {'title' => '测试'})
    docs = build.fetch('documents')
    assert_equal ['/blog/非链接/', '/research/'], docs.map { |d| d['path'] }
    sections = docs.last.fetch('sections')
    text = sections.map { |s| s['text'] }.join
    assert_includes text, 'The left gripper closes.'
    assert_includes text, 'One grasp succeeded.'
    assert_includes text, '模型' * 2400 + '末段'
    refute_match(/Hidden draft|Assistant controls|Menu|00:00/, text)
    assert sections.all? { |s| s['heading'] == 'Tests' && s['anchor'] == 'trials' && s['text'].size <= 1200 }
  end

  def test_playlist_ids_and_rendered_content_match_without_private_metadata
    publish('day-lab/music/index.html', '<main><h2>Playlists</h2><p>First album</p></main>',
            {'playlists' => [{'title' => 'First album', 'zh' => {'title' => '中文', 'draft_note' => 'private'},
                              'tracks' => [{'title' => 'One'}, {'title' => 'Two', 'id' => 'custom'}]}]})
    playlist = build.fetch('playlists').first
    assert_equal '/day-lab/music/', playlist['path']
    assert_equal 'list-1', playlist['id']
    assert_equal %w[list-1-track-1 custom], playlist['tracks'].map { |t| t['id'] }
    assert_equal({'title' => '中文'}, playlist['zh'])
  end

  def test_preserves_public_link_destinations_and_labels_only
    publish('research/index.html', <<~HTML)
      <main><nav><a href="/menu-only">Menu</a></nav>
      <h2 id="paper"><a href="https://doi.org/10.1000/example">Published paper</a></h2>
      <p>For details <a href="../notes/#methods">read the notes</a>.</p>
      <a title="知乎" href="https://www.zhihu.com/people/author"><i></i></a>
      <a href="https://example.com/unlabelled"><i></i></a>
      <a href="https://example.com/article?article=123">read paper</a>
      <a href="/auth/github">Sign in</a><a href="mailto:private@example.com">Email</a>
      <a href="https://user:password@example.com/">Preview</a><a href="/file?access_token=private">Export</a>
      <a hidden href="/hidden">Hidden</a><a href="javascript:void(0)">Open</a></main>
    HTML
    text = build.dig('documents', 0, 'sections').map { |section| section['text'] }.join
    assert_includes text, 'https://doi.org/10.1000/example'
    assert_includes text, 'read the notes (https://example.org/profile/notes/#methods)'
    assert_includes text, '知乎 (https://www.zhihu.com/people/author)'
    assert_includes text, 'read paper (https://example.com/article?article=123)'
    refute_match(%r{menu-only|unlabelled|/auth/github|private|password|mailto:|/hidden|javascript:}, text)
  end
end
