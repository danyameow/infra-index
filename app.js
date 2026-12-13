/* ==========================================================================
   Инфра-Индекс — карта районов, масштаб, выбор территории и карточка района.
   Данные: window.INFRA_DISTRICTS (districts-data.js).
   ========================================================================== */

(() => {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  
  const CATEGORY_LABELS = {
    school: 'Школы и детские сады',
    college: 'Колледжи и организации СПО',
    university: 'Вузы',
    additional_education: 'Организации дополнительного образования',
    library: 'Библиотеки',
    adult_clinic: 'Взрослые поликлиники',
    children_clinic: 'Детские поликлиники',
    sport: 'Спортивные объекты',
    museum: 'Музеи и выставочные залы',
    theater: 'Театры и концертные залы',
    park_area: 'Парки и озеленённые территории'
  };

  const PROFILE_CATEGORIES = {
    all: ['school', 'college', 'university', 'additional_education', 'library', 
          'adult_clinic', 'children_clinic', 'sport', 'museum', 'theater', 'park_area'],
    family: ['school', 'children_clinic', 'additional_education', 'sport', 'park_area'],
    youth: ['college', 'university', 'additional_education', 'library', 'sport', 'museum', 'theater'],
    senior: ['adult_clinic', 'library', 'park_area', 'museum', 'theater']
  };
  
  const AREAS = [
    { id: 'zelenograd', label: 'ЗелАО', title: 'Зеленоградский административный округ' },
    { id: 'moscow', label: 'Москва', title: 'Москва в пределах МКАД' },
    { id: 'tinao', label: 'ТиНАО', title: 'Троицкий и Новомосковский административные округа' }
  ];

  const DISTRICTS = Array.isArray(window.INFRA_DISTRICTS) ? window.INFRA_DISTRICTS : [];
  if (!DISTRICTS.length) {
    console.error('Инфра-Индекс: данные районов (INFRA_DISTRICTS) не загружены.');
    return;
  }

  const mobileQuery = window.matchMedia('(max-width: 760px)');
  const hoverQuery = window.matchMedia('(hover: hover)');
  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

  const stage = document.getElementById('mapStage');
  const viewport = document.getElementById('mapViewport');
  const mapArt = document.getElementById('mapArt');
  const svg = document.getElementById('moscowMap');
  const layer = document.getElementById('districtLayer');
  const tooltip = document.getElementById('mapTooltip');

  const areaSwitcher = document.querySelector('.area-switcher');
  const areaStatus = document.getElementById('areaStatus');
  const zoomInBtn = document.getElementById('zoomIn');
  const zoomOutBtn = document.getElementById('zoomOut');

  const panel = document.getElementById('sidePanel');
  const panelTitle = document.getElementById('panelTitle');
  const panelCopy = document.getElementById('panelCopy');
  const indexValue = document.getElementById('indexValue');
  const indexMeter = document.getElementById('indexMeter');
  const populationValue = document.getElementById('populationVal');
  const areaValue = document.getElementById('areaVal');
  const metricList = document.getElementById('metricList');
  const metricsExpand = document.getElementById('metricsExpand');
  const profileSelect = document.getElementById('profileSelect');
  const closePanelBtn = document.getElementById('closePanel');

  const nodes = new Map();
  const areaBounds = new Map();

  let areaId = 'moscow';
  let selectedId = null;
  let baseView = { x: 0, y: 0, w: 1000, h: 650 };
  let view = { ...baseView };
  let glideFrame = 0;
  let suppressClick = false;
  let suppressTimer = 0;
  let hoveredGroup = null;
  let tooltipFrame = 0;
  let lastPointer = { x: 0, y: 0 };
  let lockedScrollY = 0;
  let lastWidth = 0;
  let resizeTimer = 0;

  /* ------------------------------------------------------------------------
     География
     ------------------------------------------------------------------------ */

  function matchesArea(district, id) {
    if (id === 'zelenograd') return district.ao === 'Зеленоградский';
    if (id === 'tinao') return district.ao === 'Троицкий' || district.ao === 'Новомосковский';
    return district.ao !== 'Зеленоградский'
      && district.ao !== 'Троицкий'
      && district.ao !== 'Новомосковский';
  }

  function boundsFor(id) {
    if (!areaBounds.has(id)) {
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (const district of DISTRICTS) {
        if (!matchesArea(district, id)) continue;
        const box = district.bbox;
        x0 = Math.min(x0, box.x);
        y0 = Math.min(y0, box.y);
        x1 = Math.max(x1, box.x + box.w);
        y1 = Math.max(y1, box.y + box.h);
      }
      areaBounds.set(id, { x: x0, y: y0, x2: x1, y2: y1 });
    }
    return areaBounds.get(id);
  }

  function viewportSize() {
    const rect = viewport.getBoundingClientRect();
    return { w: Math.max(1, rect.width), h: Math.max(1, rect.height) };
  }

  function fitArea(id) {
    const bounds = boundsFor(id);
    const { w: viewportWidth, h: viewportHeight } = viewportSize();
    const aspect = viewportWidth / viewportHeight;
    const span = Math.min(bounds.x2 - bounds.x, bounds.y2 - bounds.y);
    const padding = clamp(span * 0.06, 10, 28);

    let width = bounds.x2 - bounds.x + padding * 2;
    let height = bounds.y2 - bounds.y + padding * 2;
    if (width / height < aspect) width = height * aspect;
    else height = width / aspect;

    return {
      x: (bounds.x + bounds.x2) / 2 - width / 2,
      y: (bounds.y + bounds.y2) / 2 - height / 2,
      w: width,
      h: height
    };
  }

  function constrain(next) {
    const bounds = boundsFor(areaId);
    const result = { ...next };
    const boundsWidth = bounds.x2 - bounds.x;
    const boundsHeight = bounds.y2 - bounds.y;

    if (result.w >= boundsWidth) result.x = (bounds.x + bounds.x2 - result.w) / 2;
    else result.x = clamp(result.x, bounds.x - result.w * 0.08, bounds.x2 - result.w * 0.92);

    if (result.h >= boundsHeight) result.y = (bounds.y + bounds.y2 - result.h) / 2;
    else result.y = clamp(result.y, bounds.y - result.h * 0.08, bounds.y2 - result.h * 0.92);

    return result;
  }

  /* ------------------------------------------------------------------------
     Камера карты (viewBox — единственный источник истины)
     ------------------------------------------------------------------------ */

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function round(value) {
    return Math.round(value * 100) / 100;
  }

  function setView(next) {
    view = { ...next };
    svg.setAttribute('viewBox', [round(view.x), round(view.y), round(view.w), round(view.h)].join(' '));
  }

  function clientToView(clientX, clientY, fromView = view) {
    const rect = viewport.getBoundingClientRect();
    const scale = Math.min(rect.width / fromView.w, rect.height / fromView.h);
    const offsetX = (rect.width - fromView.w * scale) / 2;
    const offsetY = (rect.height - fromView.h * scale) / 2;
    return {
      x: fromView.x + (clientX - rect.left - offsetX) / scale,
      y: fromView.y + (clientY - rect.top - offsetY) / scale
    };
  }

  function viewOffset(clientX, clientY, fromView) {
    const rect = viewport.getBoundingClientRect();
    const scale = Math.min(rect.width / fromView.w, rect.height / fromView.h);
    const offsetX = (rect.width - fromView.w * scale) / 2;
    const offsetY = (rect.height - fromView.h * scale) / 2;
    return {
      x: (clientX - rect.left - offsetX) / scale,
      y: (clientY - rect.top - offsetY) / scale
    };
  }

  function pxPerUnit(fromView) {
    const rect = viewport.getBoundingClientRect();
    return Math.min(rect.width / fromView.w, rect.height / fromView.h);
  }

  function cancelGlide() {
    if (glideFrame) cancelAnimationFrame(glideFrame);
    glideFrame = 0;
  }

  function glide(target, duration = 460) {
    cancelGlide();
    const to = constrain(target);

    if (motionQuery.matches || duration <= 0) {
      setView(to);
      return;
    }

    const from = { ...view };
    const started = performance.now();
    const ease = (t) => 1 - Math.pow(1 - t, 4);

    const step = (now) => {
      const t = Math.min(1, (now - started) / duration);
      const e = ease(t);
      setView({
        x: from.x + (to.x - from.x) * e,
        y: from.y + (to.y - from.y) * e,
        w: from.w + (to.w - from.w) * e,
        h: from.h + (to.h - from.h) * e
      });
      if (t < 1) glideFrame = requestAnimationFrame(step);
      else glideFrame = 0;
    };

    glideFrame = requestAnimationFrame(step);
  }

  function viewsClose(a, b, tolerance = 0.75) {
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y)
      + Math.abs(a.w - b.w) + Math.abs(a.h - b.h) < tolerance;
  }

  function resetView(animate = true) {
    const target = fitArea(areaId);
    if (viewsClose(view, target)) {
      setView(target);
      return;
    }
    glide(target, animate ? 480 : 0);
  }

  function zoomAt(factor, clientX, clientY, animate = true) {
    const minWidth = baseView.w / 10;
    const maxWidth = baseView.w * 1.4;
    const width = clamp(view.w * factor, minWidth, maxWidth);
    if (Math.abs(width - view.w) < 0.3) return;

    const anchor = clientToView(clientX, clientY);
    const ratio = width / view.w;
    const next = constrain({
      x: anchor.x - (anchor.x - view.x) * ratio,
      y: anchor.y - (anchor.y - view.y) * ratio,
      w: width,
      h: view.h * ratio
    });

    if (animate) glide(next, 220);
    else setView(next);
  }

  function viewportCenter() {
    const rect = viewport.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }

  function focusDistrict(district) {
    const bounds = district.bbox;
    const isMobile = mobileQuery.matches;
    const { w: viewportWidth, h: viewportHeight } = viewportSize();
    const aspect = viewportWidth / viewportHeight;

    // Район занимает около 40% кадра — одинаково читаемо для крупных
    // муниципальных округов и для небольших районов Зеленограда.
    const fraction = 0.4;
    let width = Math.max(bounds.w / fraction, bounds.h / fraction * aspect);
    width = clamp(width, baseView.w / 12, baseView.w);
    const height = width / aspect;

    let centerRatio = 0.5;
    if (!isMobile) {
      const panelRect = panel.getBoundingClientRect();
      const panelGap = parseFloat(getComputedStyle(panel).right) || 0;
      const occupied = Math.min(viewportWidth * 0.62, panelRect.width + panelGap);
      centerRatio = clamp((viewportWidth - occupied) / 2 / viewportWidth, 0.24, 0.5);
    }

    return constrain({
      x: bounds.cx - centerRatio * width,
      y: bounds.cy - height / 2,
      w: width,
      h: height
    });
  }

  /* ------------------------------------------------------------------------
     Построение карты
     ------------------------------------------------------------------------ */
function updateMapColors() {
  const profile = profileSelect.value;
  const colorLow = [115, 150, 170];   
  const colorMid = [225, 175, 95];   
  const colorHigh = [205, 105, 90];  

  for (const { path, data } of nodes.values()) {
    const score = data.scores ? data.scores[profile] : null;
    
    if (!Number.isFinite(score)) {
      path.setAttribute('fill', '#E8E5DF');
      continue;
    }
    
    const t = Math.max(0, Math.min(1, score / 10));
    
    let r, g, b;
    if (t < 0.5) {
      const localT = t * 2; 
      r = Math.round(colorLow[0] + (colorMid[0] - colorLow[0]) * localT);
      g = Math.round(colorLow[1] + (colorMid[1] - colorLow[1]) * localT);
      b = Math.round(colorLow[2] + (colorMid[2] - colorLow[2]) * localT);
    } else {
      const localT = (t - 0.5) * 2; 
      r = Math.round(colorMid[0] + (colorHigh[0] - colorMid[0]) * localT);
      g = Math.round(colorMid[1] + (colorHigh[1] - colorMid[1]) * localT);
      b = Math.round(colorMid[2] + (colorHigh[2] - colorMid[2]) * localT);
    }
    
    path.setAttribute('fill', `rgb(${r}, ${g}, ${b})`);
  }
}

  function buildMap() {
    const fragment = document.createDocumentFragment();

    for (const district of DISTRICTS) {
      const group = document.createElementNS(SVG_NS, 'g');
      group.dataset.id = district.id;

      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', district.d);
      path.setAttribute('fill-rule', 'evenodd');
      path.setAttribute('class', 'district');
      path.setAttribute('tabindex', '0');
      path.setAttribute('role', 'button');
      path.setAttribute('aria-label', `${district.name}, ${district.ao} административный округ`);

      group.append(path);
      fragment.append(group);
      nodes.set(district.id, { group, path, data: district });
    }

    layer.append(fragment);
  }

  function updateVisibility() {
    for (const { group, data } of nodes.values()) {
      group.style.display = matchesArea(data, areaId) ? '' : 'none';
    }
  }

  function updateAreaButtons() {
    const activeArea = AREAS.find((item) => item.id === areaId);

    for (const button of areaSwitcher.querySelectorAll('[data-area]')) {
      const meta = AREAS.find((item) => item.id === button.dataset.area);
      const active = button.dataset.area === areaId;
      button.setAttribute('aria-pressed', String(active));
      if (meta) {
        button.title = meta.title;
        button.setAttribute('aria-label', meta.title);
      }
    }

    if (activeArea) {
      svg.setAttribute('aria-label', `Карта районов: ${activeArea.title}`);
    }
  }

  function setArea(nextArea) {
    if (!AREAS.some((item) => item.id === nextArea)) return;

    if (nextArea === areaId) {
      resetView(true);
      return;
    }

    areaId = nextArea;
    updateVisibility();
    updateAreaButtons();

    const activeArea = AREAS.find((item) => item.id === areaId);
    if (areaStatus && activeArea) {
      areaStatus.textContent = `Показана территория: ${activeArea.title}.`;
    }

    if (stage.classList.contains('panel-open')) closePanelUi();
    clearSelection();
    baseView = fitArea(areaId);
    glide(baseView, 480);
  }

  /* ------------------------------------------------------------------------
     Карточка района
     ------------------------------------------------------------------------ */

  function numberFormat(value) {
    return Number(value || 0).toLocaleString('ru-RU');
  }

  function areaFormat(value) {
    return `${Number(value || 0).toLocaleString('ru-RU', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1
    })} км²`;
  }

  function objectsWord(count) {
    const mod10 = count % 10;
    const mod100 = count % 100;
    if (mod10 === 1 && mod100 !== 11) return 'объект';
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'объекта';
    return 'объектов';
  }

  function categoryCount(district, key) {
    const counts = district.counts || {};
    if (key === 'school') {
      return (counts.school || 0) + (counts.kindergarten || 0);
    }

    if (key === 'park_area') {
      return district.park_area_ha || 0;
    }
    return counts[key] || 0;
  }

  function metricRow(label, value) {
    const row = document.createElement('div');
    row.className = 'metric';

    const name = document.createElement('span');
    name.className = 'metric-label';
    name.textContent = label;

    const amount = document.createElement('span');
    amount.className = 'metric-val';
    amount.textContent = value;

    row.append(name, amount);
    return row;
  }

  function renderProfile(district) {
    const profile = profileSelect.value;
    const score = district.scores ? district.scores[profile] : null;
    const hasScore = Number.isFinite(score);

    indexValue.textContent = hasScore ? score.toFixed(1).replace('.', ',') : 'н/д';
    indexMeter.style.setProperty('--score', `${hasScore ? clamp(score * 10, 0, 100) : 0}%`);
    populationValue.textContent = numberFormat(district.population);
    areaValue.textContent = areaFormat(district.area_km2);

    const categories = PROFILE_CATEGORIES[profile] || PROFILE_CATEGORIES.all;
    const rows = categories.map((key) => {
      const count = categoryCount(district, key);
      if (key === 'park_area') {
        const value = count > 0 
            ? `${Number(count).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} га` 
            : '—';
        return metricRow(CATEGORY_LABELS[key], value);
      }
      return metricRow(CATEGORY_LABELS[key] || key, `${numberFormat(count)} ${objectsWord(count)}`);
    });

    metricList.replaceChildren(...rows);
    metricList.classList.remove('expanded');
    metricsExpand.hidden = categories.length <= 3; 
    metricsExpand.textContent = 'Показать все категории';
    metricsExpand.setAttribute('aria-expanded', 'false');
  }

  function updatePanel(district) {
    panelTitle.textContent = district.name;
    panelCopy.textContent = `${district.ao} административный округ · ${district.type.toLowerCase()}`;
    renderProfile(district);
  }

  function lockScroll() {
    if (document.body.classList.contains('scroll-locked')) return;
    lockedScrollY = window.scrollY;
    document.body.style.top = `-${lockedScrollY}px`;
    document.body.classList.add('scroll-locked');
  }

  function unlockScroll() {
    if (!document.body.classList.contains('scroll-locked')) return;
    const top = lockedScrollY;
    document.body.classList.remove('scroll-locked');
    document.body.style.top = '';
    const root = document.documentElement;
    const previousBehavior = root.style.scrollBehavior;
    root.style.scrollBehavior = 'auto';
    window.scrollTo(0, top);
    root.style.scrollBehavior = previousBehavior;
  }

  function openPanelUi() {
    if (stage.classList.contains('panel-open')) return;
    stage.classList.add('panel-open');
    panel.inert = false;
    panel.removeAttribute('aria-hidden');
    panel.scrollTop = 0;
    if (mobileQuery.matches) lockScroll();
    requestAnimationFrame(() => closePanelBtn.focus({ preventScroll: true }));
  }

  function closePanelUi() {
    if (panel.contains(document.activeElement)) document.activeElement.blur();
    stage.classList.remove('panel-open');
    panel.inert = true;
    panel.setAttribute('aria-hidden', 'true');
    unlockScroll();
  }

  function clearSelection() {
    if (selectedId) {
      const previous = nodes.get(selectedId);
      previous?.path.classList.remove('selected');
    }
    selectedId = null;
    clearHover();
  }

  function selectDistrict(id) {
    const node = nodes.get(id);
    if (!node || !matchesArea(node.data, areaId)) return;

    const wasOpen = stage.classList.contains('panel-open');

    if (selectedId && selectedId !== id) {
      nodes.get(selectedId)?.path.classList.remove('selected');
    }

    selectedId = id;
    node.path.classList.add('selected');
    layer.append(node.group);
    
    const districtColor = node.path.getAttribute('fill');
    panel.style.setProperty('--district-color', districtColor || 'var(--coral)');

    clearHover();
    updatePanel(node.data);

    if (!wasOpen) openPanelUi();
    glide(focusDistrict(node.data), wasOpen ? 420 : 560);
  }

  function closePanel() {
    if (!stage.classList.contains('panel-open')) return;

    const focusId = selectedId;
    closePanelUi();
    clearSelection();
    glide(fitArea(areaId), 460);

    if (focusId) {
      const node = nodes.get(focusId);
      if (node && matchesArea(node.data, areaId)) {
        node.path.focus({ preventScroll: true });
      }
    }
  }

  /* ------------------------------------------------------------------------
     Наведение и подсказка
     ------------------------------------------------------------------------ */

  function placeTooltip(clientX, clientY) {
    if (!tooltip.classList.contains('visible')) return;

    const stageRect = stage.getBoundingClientRect();
    const width = tooltip.offsetWidth;
    const height = tooltip.offsetHeight;
    let x = clientX - stageRect.left + 16;
    let y = clientY - stageRect.top + 16;

    if (x + width > stageRect.width - 12) x = clientX - stageRect.left - width - 16;
    if (y + height > stageRect.height - 12) y = clientY - stageRect.top - height - 16;

    tooltip.style.left = `${Math.max(12, x)}px`;
    tooltip.style.top = `${Math.max(12, y)}px`;
  }

  function scheduleTooltip() {
    if (tooltipFrame) return;
    tooltipFrame = requestAnimationFrame(() => {
      tooltipFrame = 0;
      placeTooltip(lastPointer.x, lastPointer.y);
    });
  }

  function clearHover() {
    if (hoveredGroup) {
      hoveredGroup.querySelector('.district')?.classList.remove('hovered');
      hoveredGroup = null;
    }
    mapArt.classList.remove('has-hover');
    tooltip.classList.remove('visible');
  }

  function setHovered(group, clientX, clientY) {
    if (!hoverQuery.matches || stage.classList.contains('panel-open')) return;
    lastPointer = { x: clientX, y: clientY };

    if (hoveredGroup === group) {
      scheduleTooltip();
      return;
    }

    clearHover();
    hoveredGroup = group;
    group.querySelector('.district')?.classList.add('hovered');
    mapArt.classList.add('has-hover');

    const node = nodes.get(group.dataset.id);
    if (node) {
      tooltip.textContent = node.data.name;
      tooltip.classList.add('visible');
      scheduleTooltip();
    }
  }

  layer.addEventListener('pointerover', (event) => {
    const group = event.target.closest('g[data-id]');
    if (group) setHovered(group, event.clientX, event.clientY);
  });

  layer.addEventListener('pointermove', (event) => {
    if (!hoveredGroup) return;
    lastPointer = { x: event.clientX, y: event.clientY };
    scheduleTooltip();
  });

  layer.addEventListener('pointerout', (event) => {
    if (!event.relatedTarget || !layer.contains(event.relatedTarget)) clearHover();
  });

  stage.addEventListener('pointerleave', clearHover);
  window.addEventListener('scroll', clearHover, { passive: true });

  /* ------------------------------------------------------------------------
     Жесты: перетаскивание, пинч, колесо
     ------------------------------------------------------------------------ */

  const pointers = new Map();
  let gesture = null;

  function markSuppressedClick() {
    suppressClick = true;
    clearTimeout(suppressTimer);
    suppressTimer = setTimeout(() => { suppressClick = false; }, 340);
  }

  viewport.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    cancelGlide();

    if (pointers.size === 1) {
      if (event.pointerType === 'touch') {
        gesture = null; 
      } else {
        gesture = { 
          type: 'pan', 
          startX: event.clientX, 
          startY: event.clientY, 
          startView: { ...view }, 
          moved: false 
        };
      }
    } else if (pointers.size === 2) {
      const [first, second] = [...pointers.values()];
      const mid = midpoint(first, second);

      gesture = {
        type: mobileQuery.matches ? 'pan' : 'pinch', 
        startX: mid.x, 
        startY: mid.y,
        startDistance: Math.max(1, distance(first, second)),
        startMid: mid,
        startView: { ...view },
        moved: false
      };
      
      viewport.classList.add('is-dragging');
      for (const pointerId of pointers.keys()) {
        try { viewport.setPointerCapture(pointerId); } catch { /* pointer already gone */ }
      }
    }
  }, { passive: true });  
  
  viewport.addEventListener('pointermove', (event) => {
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (!gesture) return;

    if (gesture.type === 'pan') {
      let currentX = event.clientX;
      let currentY = event.clientY;

      if (pointers.size === 2) {
        const [first, second] = [...pointers.values()].slice(0, 2);
        const mid = midpoint(first, second);
        currentX = mid.x;
        currentY = mid.y;
      }

      const dx = currentX - gesture.startX;
      const dy = currentY - gesture.startY;

      if (!gesture.moved) {
        if (Math.hypot(dx, dy) < 4) return;
        gesture.moved = true;
        viewport.classList.add('is-dragging');
        try { viewport.setPointerCapture(event.pointerId); } catch { /* noop */ }
      }

      const scale = pxPerUnit(gesture.startView);
      setView(constrain({
        x: gesture.startView.x - dx / scale,
        y: gesture.startView.y - dy / scale,
        w: gesture.startView.w,
        h: gesture.startView.h
      }));
      return;
    }

    if (gesture.type === 'pinch' && pointers.size >= 2 && !mobileQuery.matches) {
      const [first, second] = [...pointers.values()].slice(0, 2);
      const mid = midpoint(first, second);
      const dist = Math.max(1, distance(first, second));
      const start = gesture.startView;
      const anchor = clientToView(gesture.startMid.x, gesture.startMid.y, start);
      const ratio = gesture.startDistance / dist;
      const width = clamp(start.w * ratio, baseView.w / 10, baseView.w * 1.4);
      const height = width * start.h / start.w;
      const offset = viewOffset(mid.x, mid.y, { ...start, w: width, h: height });

      setView(constrain({
        x: anchor.x - offset.x,
        y: anchor.y - offset.y,
        w: width,
        h: height
      }));
    }
  }, { passive: true });

  function distance(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function midpoint(a, b) {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }

  function endPointer(event) {
    if (!pointers.has(event.pointerId)) return;
    const wasGesture = gesture;
    pointers.delete(event.pointerId);

    if (wasGesture?.moved) markSuppressedClick();

    if (pointers.size === 1) {
      const [point] = [...pointers.values()];
      gesture = {
        type: 'pan',
        startX: point.x,
        startY: point.y,
        startView: { ...view },
        moved: true
      };
    } else if (pointers.size === 0) {
      gesture = null;
      viewport.classList.remove('is-dragging');
    }
  }

  viewport.addEventListener('pointerup', endPointer);
  viewport.addEventListener('pointercancel', endPointer);

  viewport.addEventListener('wheel', (event) => {
    if (!(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    zoomAt(event.deltaY < 0 ? 0.88 : 1.14, event.clientX, event.clientY, false);
  }, { passive: false });

  /* ------------------------------------------------------------------------
     Клики и клавиатура
     ------------------------------------------------------------------------ */

  layer.addEventListener('click', (event) => {
    if (suppressClick) return;
    const group = event.target.closest('g[data-id]');
    if (group) selectDistrict(group.dataset.id);
  });

  layer.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const path = event.target.closest('.district');
    if (!path) return;
    event.preventDefault();
    selectDistrict(path.parentElement.dataset.id);
  });

  viewport.addEventListener('click', (event) => {
    if (suppressClick) return;
    if (event.target.closest('.district')) return;
    if (stage.classList.contains('panel-open')) closePanel();
    else if (!viewsClose(view, baseView)) resetView(true);
  });

  zoomInBtn.addEventListener('click', () => {
    const point = viewportCenter();
    zoomAt(1 / 1.35, point.x, point.y, true);
  });

  zoomOutBtn.addEventListener('click', () => {
    const point = viewportCenter();
    zoomAt(1.35, point.x, point.y, true);
  });

  areaSwitcher.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-area]');
    if (button) setArea(button.dataset.area);
  });

  areaSwitcher.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    const buttons = [...areaSwitcher.querySelectorAll('button[data-area]')];
    const index = buttons.indexOf(document.activeElement);
    if (index < 0) return;
    event.preventDefault();
    const step = event.key === 'ArrowRight' ? 1 : -1;
    const next = buttons[(index + step + buttons.length) % buttons.length];
    next.focus();
    next.click();
  });

  closePanelBtn.addEventListener('click', closePanel);

  profileSelect.addEventListener('change', () => {
    if (!selectedId) return;
    const node = nodes.get(selectedId);
    if (node) {
      renderProfile(node.data);
      updateMapColors();
      const districtColor = node.path.getAttribute('fill');
      panel.style.setProperty('--district-color', districtColor || 'var(--coral)');
    }
  });
  metricsExpand.addEventListener('click', () => {
    const expanded = !metricList.classList.contains('expanded');
    metricList.classList.toggle('expanded', expanded);
    metricsExpand.textContent = expanded ? 'Свернуть список' : 'Показать все категории';
    metricsExpand.setAttribute('aria-expanded', String(expanded));
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (stage.classList.contains('panel-open')) closePanel();
    else if (!viewsClose(view, baseView)) resetView(true);
  });

  /* ------------------------------------------------------------------------
     Изменение размера окна
     ------------------------------------------------------------------------ */

  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const width = viewportSize().w;
      const widthChanged = Math.abs(width - lastWidth) > 2;
      lastWidth = width;
      baseView = fitArea(areaId);

      if (widthChanged) {
        if (selectedId) {
          const node = nodes.get(selectedId);
          if (node) glide(focusDistrict(node.data), 0);
        } else {
          glide(fitArea(areaId), 0);
        }
      } else {
        // Высота меняется при сворачивании адресной строки на телефоне:
        // сохраняем масштаб и подгоняем кадр под новый аспект.
        const targetHeight = view.w * viewportSize().h / viewportSize().w;
        setView(constrain({
          ...view,
          y: view.y + (view.h - targetHeight) / 2,
          h: targetHeight
        }));
      }
    }, 160);
  });

  /* ------------------------------------------------------------------------
     Запуск
     ------------------------------------------------------------------------ */
  
  buildMap();
  panel.inert = true;
  panel.setAttribute('aria-hidden', 'true');
  updateVisibility();
  updateAreaButtons();
  updateMapColors();

  lastWidth = viewportSize().w;
  baseView = fitArea(areaId);
  setView(baseView);
})();
