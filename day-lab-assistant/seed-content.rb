require 'json'
require 'yaml'

root = File.expand_path('..', __dir__)
sections = {
  'recipes' => ['Recipes & DIY', '配方与手作'],
  'places' => ['Places', '足迹'],
  'writing' => ['Writing', '我的创作'],
  'books-music' => ['Books & Music', '书与音乐']
}

def insert(kind, id, payload)
  fields = [kind, id, JSON.generate(payload)].map { |value| "'" + value.gsub("'", "''") + "'" }
  puts "INSERT OR IGNORE INTO day_lab_content (kind, id, live) VALUES (#{fields.join(', ')});"
end

sections.each_with_index do |(id, (title, title_zh)), order|
  insert('section', id, { title: title, titleZh: title_zh, order: order })
end

recipes = JSON.parse(File.read(File.join(root, '_data/day_lab.json')))
recipes.each_with_index do |recipe, order|
  insert('recipe', recipe.delete('id'), recipe.merge('order' => order))
end

playlists = YAML.safe_load(File.read(File.join(root, '_pages/day-lab-books-music.html')).split(/^---\s*$\n/, 3).fetch(1))
playlists.fetch('playlists').each_with_index do |playlist, order|
  insert('playlist', playlist.delete('id'), playlist.merge('order' => order))
end
