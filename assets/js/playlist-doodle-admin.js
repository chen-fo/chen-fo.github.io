(() => {
  'use strict';

  const libraryPath = '/day-lab/admin/icons';
  const imagePath = '/day-lab/image/';
  const adminImagePath = '/day-lab/admin/image';
  const imageTypes = 'image/jpeg,image/png,image/webp,image/gif';
  const maxImageSize = 3 * 1024 * 1024;

  function element(tag, value, className) {
    const node = document.createElement(tag);
    if (value != null) node.textContent = value;
    if (className) node.className = className;
    return node;
  }

  function button(label, action, key) {
    const control = element('button', label, 'btn');
    control.type = 'button';
    if (key) control.dataset.doodleFocus = key;
    control.addEventListener('click', action);
    return control;
  }

  function field(label, control, key) {
    const wrapper = element('label', null, 'admin-field');
    control.dataset.doodleFocus = key;
    control.setAttribute('aria-label', label);
    wrapper.append(element('span', label), control);
    return wrapper;
  }

  window.createPlaylistDoodleEditor = chinese => {
    const visuals = window.playlistDoodles;
    if (!visuals) return null;

    const t = (en, zh) => chinese() ? zh : en;
    const nameOf = icon => chinese() ? icon.nameZh || icon.name : icon.name;
    const imageUrls = new Map();
    const imageLoads = new Map();
    let account, view, editing, generation = 0;
    let saved = [];
    let loading, saving, loaded, loadFailed;
    let activeSlot = visuals.slots[0].id;
    let additionOpen = false;
    let kind = 'emoji';
    let title = '';
    let glyph = '';
    let file = null;
    let pendingImage = null;
    let status = null;

    function safeImageUrl(value) {
      if (value.startsWith(imagePath)) return imageUrls.get(value) || '';
      try {
        const url = new URL(value, location.href);
        return url.protocol === 'https:' || (url.protocol === 'http:' && url.origin === location.origin) ? url.href : '';
      } catch {
        return '';
      }
    }

    function loadPrivateImage(url) {
      if (!url?.startsWith(imagePath) || !account?.viewer?.owner || imageUrls.has(url)) return Promise.resolve();
      if (imageLoads.has(url)) return imageLoads.get(url);
      const currentGeneration = generation;
      const task = account.requestRaw(adminImagePath + '/' + url.slice(imagePath.length)).then(response => {
        if (!response.ok) throw new Error('unavailable');
        return response.blob();
      }).then(blob => {
        if (generation === currentGeneration) imageUrls.set(url, URL.createObjectURL(blob));
      }).catch(() => {}).finally(() => {
        if (imageLoads.get(url) === task) imageLoads.delete(url);
      });
      imageLoads.set(url, task);
      return task;
    }

    function iconPicture(icon) {
      const picture = element('span', icon?.emoji || '', 'admin-doodle-picture');
      picture.setAttribute('aria-hidden', 'true');
      if (!icon?.url) return picture;
      const image = element('img');
      image.alt = '';
      picture.append(image);
      const show = () => {
        const url = safeImageUrl(icon.url);
        if (url) image.src = url;
      };
      show();
      loadPrivateImage(icon.url).then(show);
      return picture;
    }

    function preview(doodles) {
      const holder = element('div', null, 'admin-doodle-preview');
      const draw = () => holder.replaceChildren(visuals.render(doodles, {imageUrl: safeImageUrl}));
      draw();
      const privateUrls = Object.values(doodles || {}).map(icon => icon.url)
        .filter(url => url?.startsWith(imagePath) && !imageUrls.has(url));
      if (privateUrls.length) Promise.all(privateUrls.map(loadPrivateImage)).then(() => {
        if (holder.isConnected) draw();
      });
      return holder;
    }

    function sameIcon(left, right) {
      return Boolean(left && right && (left.emoji ? left.emoji === right.emoji : left.url && left.url === right.url));
    }

    function selectIcon(icon) {
      if (!editing) return;
      const doodles = editing.doodles ??= {};
      if (icon) {
        const {name, nameZh, emoji, url} = icon;
        doodles[activeSlot] = {name, ...(nameZh ? {nameZh} : {}), ...(emoji ? {emoji} : {url})};
      } else delete doodles[activeSlot];
      view.changed();
      paint();
    }

    function areaControls() {
      const group = element('div', null, 'admin-doodle-slots');
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', t('Doodle areas', '涂鸦区域'));
      for (const slot of visuals.slots) {
        const label = nameOf(slot);
        const control = button(null, () => {
          activeSlot = slot.id;
          paint();
        }, 'area-' + slot.id);
        control.setAttribute('aria-pressed', String(activeSlot === slot.id));
        const icon = editing.doodles?.[slot.id];
        control.append(iconPicture(icon), element('span', label));
        if (icon) control.setAttribute('aria-label', label + ' · ' + nameOf(icon));
        group.append(control);
      }
      const controls = element('div', null, 'admin-actions');
      const original = button(t('Use original doodles', '恢复原版涂鸦'), () => {
        delete editing.doodles;
        view.changed();
        paint();
      }, 'original');
      original.disabled = !editing.doodles;
      const clear = button(t('Clear selected area', '清空选中区域'), () => selectIcon(null), 'clear');
      clear.disabled = !editing.doodles?.[activeSlot];
      const clearAll = button(t('Clear all areas', '清空全部区域'), () => {
        editing.doodles = {};
        view.changed();
        paint();
      }, 'clear-all');
      clearAll.disabled = Boolean(editing.doodles) && !Object.keys(editing.doodles).length;
      controls.append(original, clear, clearAll);
      return [group, controls];
    }

    function iconGrid(icons) {
      const grid = element('div', null, 'admin-doodle-grid');
      for (const icon of icons) {
        const name = nameOf(icon);
        const tile = editing ? button(null, () => selectIcon(icon), 'icon-' + icon.id)
          : element('div', null, 'btn');
        if (editing) tile.setAttribute('aria-pressed', String(sameIcon(editing.doodles?.[activeSlot], icon)));
        tile.append(iconPicture(icon), element('span', name));
        grid.append(tile);
      }
      return grid;
    }

    function addIconFields() {
      const details = element('details', null, 'admin-doodle-add');
      details.open = additionOpen;
      details.append(element('summary', t('Add to icon library', '添加到图标素材库')));
      details.addEventListener('toggle', () => {
        if (details.isConnected && view.panel.contains(details)) additionOpen = details.open;
      });

      const mode = element('select');
      for (const [value, label] of [['emoji', t('Emoji or symbol', '表情或符号')], ['image', t('Upload image', '上传图片')]]) {
        const option = element('option', label);
        option.value = value;
        mode.append(option);
      }
      mode.value = kind;
      mode.addEventListener('change', () => {
        kind = mode.value;
        paint();
      });

      const name = element('input');
      name.type = 'text';
      name.maxLength = 80;
      name.value = title;
      name.addEventListener('input', () => { title = name.value; });

      const source = element('input');
      if (kind === 'emoji') {
        source.type = 'text';
        source.maxLength = 24;
        source.value = glyph;
        source.placeholder = '✦  🎧';
        source.addEventListener('input', () => { glyph = source.value; });
      } else {
        source.type = 'file';
        source.accept = imageTypes;
        source.addEventListener('change', () => {
          [file] = source.files;
          pendingImage = null;
        });
      }
      const save = button(t('Save to library', '保存到素材库'), saveIcon, 'save');
      for (const control of [name, mode, source, save]) control.disabled = Boolean(saving);
      const fields = element('div', null, 'admin-fields');
      fields.append(field(t('Icon name', '图标名称'), name, 'name'), field(t('Icon type', '图标类型'), mode, 'kind'));
      details.append(fields, field(kind === 'emoji' ? t('One emoji or symbol', '一个表情或符号') :
        t('Image · up to 3 MB', '图片 · 最大 3 MB'), source, 'media'));
      if (kind === 'image' && file) details.append(element('p', file.name, 'muted'));
      details.append(save);
      if (status) {
        const notice = element('p', t(...status), 'admin-doodle-status');
        notice.setAttribute('role', 'status');
        details.append(notice);
      }
      return details;
    }

    function paint() {
      if (!view) return;
      const {panel} = view;
      const addition = panel.querySelector('.admin-doodle-add');
      if (addition) additionOpen = addition.open;
      const focusKey = panel.contains(document.activeElement) ? document.activeElement.dataset.doodleFocus : '';
      const children = [];
      if (editing) {
        children.push(element('h3', t('Playlist doodles', '歌单涂鸦')), preview(editing.doodles),
          element('p', t('Choose an area, then choose an icon.', '先选一个区域，再点选图标。'), 'admin-block-note muted'),
          ...areaControls());
      }
      children.push(element('h3', t('Icon library', '图标素材库')),
        element('h4', t('Built-in icons', '内置图标')), iconGrid(visuals.icons),
        element('h4', t('My icons', '我的图标')));
      if (loading) {
        const progress = element('p', t('Loading your icons…', '正在加载素材…'), 'muted');
        progress.setAttribute('role', 'status');
        children.push(progress);
      } else if (loadFailed) {
        children.push(button(t('Reload my icons', '重新加载我的素材'), loadLibrary, 'reload'));
      } else if (!saved.length) {
        children.push(element('p', t('Saved icons appear here.', '保存的图标会出现在这里。'), 'muted'));
      }
      if (saved.length) children.push(iconGrid(saved));
      children.push(addIconFields());
      panel.replaceChildren(...children);
      if (focusKey) [...panel.querySelectorAll('[data-doodle-focus]')]
        .find(control => control.dataset.doodleFocus === focusKey)?.focus({preventScroll: true});
    }

    async function loadLibrary() {
      if (loading || !account?.viewer?.owner) return;
      const version = generation;
      loading = true;
      loadFailed = false;
      paint();
      try {
        const result = await account.request(libraryPath);
        if (!Array.isArray(result.icons)) throw new Error('unavailable');
        if (generation !== version) return;
        const icons = new Map(saved.map(icon => [icon.id, icon]));
        for (const icon of result.icons) icons.set(icon.id, icon);
        saved = [...icons.values()];
        loaded = true;
      } catch {
        if (generation === version) loadFailed = true;
      } finally {
        if (generation === version) {
          loading = false;
          paint();
        }
      }
    }

    async function saveIcon() {
      if (saving || !account?.viewer?.owner) return;
      const name = title.trim();
      const emoji = glyph.trim();
      const image = kind === 'image';
      if (!name || (image ? !file : !emoji)) {
        status = ['Enter a name and choose an image or symbol.', '请填写名称，并选择图片或输入符号。'];
        paint();
        return;
      }
      if (image && file.size > maxImageSize) {
        status = ['Choose an image under 3 MB.', '请选择不超过 3 MB 的图片。'];
        paint();
        return;
      }
      const version = generation;
      const selectedFile = file;
      const authorizedAccount = account;
      saving = true;
      status = ['Saving icon…', '正在保存图标…'];
      paint();
      try {
        let media = {emoji};
        if (image) {
          if (pendingImage?.file !== selectedFile) {
            const response = await authorizedAccount.requestRaw(adminImagePath, {method: 'POST', body: selectedFile});
            const result = await response.json();
            if (!response.ok || !result?.url?.startsWith(imagePath)) throw new Error('image');
            if (generation !== version || !authorizedAccount.viewer?.owner) return;
            pendingImage = {file: selectedFile, url: result.url};
          }
          media = {url: pendingImage.url};
        }
        if (!authorizedAccount.viewer?.owner) return;
        const {icon} = await authorizedAccount.request(libraryPath, {method: 'POST', body: {name, ...media}});
        if (!icon?.id) throw new Error('unavailable');
        if (generation !== version || !authorizedAccount.viewer?.owner) return;
        saved = [icon, ...saved.filter(existing => existing.id !== icon.id)];
        title = glyph = '';
        file = pendingImage = null;
        status = ['Saved to your icon library.', '已保存到我的图标。'];
      } catch (error) {
        if (generation === version) {
          status = error.message === 'invalid' && !image
            ? ['Use one emoji or symbol, then try again.', '请输入一个表情或符号后重试。']
            : error.message === 'image'
              ? ['Upload a JPG, PNG, WebP or GIF up to 3 MB.', '请上传不超过 3 MB 的 JPG、PNG、WebP 或 GIF。']
              : ['The icon could not be saved. Try again.', '暂时无法保存图标，请重试。'];
        }
      } finally {
        if (generation === version) {
          saving = false;
          paint();
        }
      }
    }

    function reset() {
      generation++;
      for (const url of imageUrls.values()) URL.revokeObjectURL(url);
      imageUrls.clear();
      imageLoads.clear();
      account = view = editing = null;
      saved = [];
      loading = saving = loaded = loadFailed = false;
      additionOpen = false;
      kind = 'emoji';
      title = glyph = '';
      file = pendingImage = status = null;
    }

    return {
      render(data, authorizedAccount, changed) {
        if (account !== authorizedAccount) reset();
        account = authorizedAccount;
        if (editing !== data) activeSlot = visuals.slots[0].id;
        editing = data;
        const panel = element('section', null, 'admin-part admin-playlist-doodles');
        view = {panel, changed};
        paint();
        if (!loaded && !loadFailed) loadLibrary();
        return panel;
      },
      preview,
      reset
    };
  };
})();
