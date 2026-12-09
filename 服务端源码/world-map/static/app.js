import * as THREE from './vendor/three.module.js';
import { OrbitControls } from './vendor/OrbitControls.js';
import { mapTimeStyle } from './day-night.js';
import { displayStatus, gameTime, cityPresence, cityCardSignature, groupCityCards, sandboxHref } from './presence.js?v=20261114-sandbox-link-1';
import { nightMaterial } from './night-material.js?v=20261114-light-boost-1';
import { outlineMaterial } from './outline-material.js?v=20261114-map-outline-1';

const $ = id => document.getElementById(id);
const embedded = new URLSearchParams(location.search).get('embedded') === '1';
const TEXTURE_STORAGE = 'ee2x-world-map-textures';
let texturesEnabled = true;
try { texturesEnabled = localStorage.getItem(TEXTURE_STORAGE) !== 'false'; } catch { /* 保留默认贴图。 */ }
document.documentElement.dataset.mapTextures = String(texturesEnabled);
const rad = Math.PI / 180;
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
let reducedMotion = motionPreference.matches;
motionPreference.addEventListener('change', event => { reducedMotion = event.matches; });
let globe, snapshot, query = '', filter = 'all', selected = null, refreshTimer;
let timeStyleTimer;
const PIN_STORAGE = 'ee2x-world-map-pinned-players';
let pinnedPlayers = new Set();
try {
  const saved = JSON.parse(localStorage.getItem(PIN_STORAGE) || '[]');
  if (Array.isArray(saved)) pinnedPlayers = new Set(saved.filter(id => /^\d{1,12}$/.test(String(id))).slice(0,50).map(String));
} catch { /* 浏览器禁止存储时仍允许本页临时标记。 */ }

function isPinned(player) { return pinnedPlayers.has(String(player.id)); }
function cityPinned(city) { return city.players.some(isPinned); }

function avatarNode(player, small = false) {
  const avatar = node('span',small ? 'mini-avatar' : 'avatar',[...player.name][0] || '远');
  if (player.avatar) {
    const image = node('img'); image.src = player.avatar; image.alt = '';
    image.loading = 'lazy'; image.decoding = 'async'; image.onerror = () => image.remove();
    avatar.append(image);
  }
  return avatar;
}

function profileStats(player) {
  const stats = node('div','map-card-stats');
  for (const [label,value] of [['段位',player.rankTier || '定级中'],['战力',player.combatPower ?? '—'],
    ['战绩',`${player.wins ?? 0} 胜 / ${player.losses ?? 0} 负`],['胜率',player.winRate == null ? '暂无对局' : `${player.winRate}%`]]) {
    const stat = node('div'); stat.title = `${label} ${value}`;
    stat.append(node('span','',label),node('b','',String(value))); stats.append(stat);
  }
  return stats;
}

function pinButton(player, city) {
  const pinned = isPinned(player);
  const button = node('button', `pin-button${pinned ? ' pinned' : ''}`);
  button.type = 'button';
  button.setAttribute('aria-pressed', String(pinned));
  button.setAttribute('aria-label', `${pinned ? '取消标记' : '标记'}${player.name}所在地`);
  button.title = city ? `${pinned ? '取消图钉' : '用图钉标记'} · ${city.city}` : '暂无城市位置，无法标记';
  button.disabled = !city;
  const icon = document.createElementNS('http://www.w3.org/2000/svg','svg');
  icon.setAttribute('viewBox','0 0 24 24'); icon.setAttribute('aria-hidden','true');
  const path = document.createElementNS(icon.namespaceURI,'path');
  path.setAttribute('d','M16 9V4l1-1V2H7v1l1 1v5l-3 3v2h14v-2l-3-3ZM12 14v8');
  icon.append(path); button.append(icon);
  button.onclick = event => {
    event.stopPropagation();
    if (!city) return;
    if (pinnedPlayers.has(String(player.id))) pinnedPlayers.delete(String(player.id));
    else pinnedPlayers.add(String(player.id));
    try { localStorage.setItem(PIN_STORAGE, JSON.stringify([...pinnedPlayers].slice(-50))); } catch {}
    if (isPinned(player)) selectCity(city.id);
    else renderList();
  };
  return button;
}

function node(tag, className, value) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (value != null) element.textContent = value;
  return element;
}

async function getJSON(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(18000), cache: 'no-store' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

function vector(lon, lat, radius = 1) {
  const phi = (90 - lat) * rad, theta = (lon + 180) * rad;
  return new THREE.Vector3(-radius * Math.sin(phi) * Math.cos(theta), radius * Math.cos(phi), radius * Math.sin(phi) * Math.sin(theta));
}

function dispose(group) {
  for (const child of [...group.children]) {
    child.traverse(item => {
      item.geometry?.dispose();
      if (item.material) { item.material.map?.dispose(); item.material.dispose(); }
    });
    group.remove(child);
  }
}

class PlayerGlobe {
  constructor(viewport) {
    this.viewport = viewport;
    this.mode = 'globe';
    this.texturesEnabled = texturesEnabled;
    this.views = {};
    this.markerCities = [];
    this.hdTiles = new Map();
    this.hdWanted = new Set();
    this.hdLoading = 0;
    this.nightDetail = {hdTiles:new Map(),hdWanted:new Set(),hdLoading:0};
    this.hdLastUpdate = 0;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(39, 1, 0.1, 100);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.setAttribute('aria-label', '三维地球：拖动旋转，滚轮缩放，点击城市光点查看玩家');
    this.renderer.domElement.setAttribute('role', 'img');
    this.renderer.domElement.tabIndex = 0;
    viewport.appendChild(this.renderer.domElement);
    this.cards = [];
    this.hoveredId = null;
    this.hoverTimer = null;
    this.cardLayer = $('map-player-cards');
    this.miniLayer = $('map-mini-cards');
    this.lastHudTextAt = -Infinity;
    this.leaders = $('card-leaders');
    for (const overlay of [this.cardLayer, this.miniLayer, this.leaders]) {
      overlay.addEventListener('pointerdown', event => event.stopPropagation());
      overlay.addEventListener('pointerup', event => event.stopPropagation());
      overlay.addEventListener('wheel', event => event.stopPropagation());
    }
    this.configureControls();
    this.scene.add(new THREE.AmbientLight(0xffffff, 2.1));
    const light = new THREE.DirectionalLight(0xded8cd, 2.4);
    light.position.set(-3, 4, -5);
    this.scene.add(light);
    this.earth = new THREE.Mesh(new THREE.SphereGeometry(1, 160, 96), new THREE.MeshPhongMaterial({ color: 0x16354b, shininess: 4 }));
    this.scene.add(this.earth);
    const atmosphere = new THREE.Mesh(new THREE.SphereGeometry(1.018, 64, 48), new THREE.ShaderMaterial({
      uniforms: { glow: { value: new THREE.Color(0xb9b2a4) } },
      vertexShader: 'varying vec3 n; varying vec3 v; void main(){vec4 p=modelViewMatrix*vec4(position,1.0); n=normalize(normalMatrix*normal);v=normalize(-p.xyz);gl_Position=projectionMatrix*p;}',
      fragmentShader: 'varying vec3 n; varying vec3 v; uniform vec3 glow; void main(){float a=pow(1.0-max(dot(n,v),0.0),4.0);gl_FragColor=vec4(glow,a*0.48);}',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.scene.add(atmosphere);
    this.atmosphere = atmosphere;
    this.flatEarth = new THREE.Mesh(new THREE.PlaneGeometry(4,2),new THREE.MeshBasicMaterial({color:0x16354b}));
    this.flatEarth.visible = false; this.scene.add(this.flatEarth);
    this.outlineSphere = new THREE.Mesh(this.earth.geometry,outlineMaterial(false));
    this.outlineFlat = new THREE.Mesh(this.flatEarth.geometry,outlineMaterial(true));
    this.outlineSphere.visible = this.outlineFlat.visible = false;
    this.scene.add(this.outlineSphere,this.outlineFlat);
    const gridPoints = [];
    for (let lon=-180;lon<=180;lon+=30) gridPoints.push(lon/90,-1,0.001,lon/90,1,0.001);
    for (let lat=-90;lat<=90;lat+=30) gridPoints.push(-2,lat/90,0.001,2,lat/90,0.001);
    const gridGeometry = new THREE.BufferGeometry(); gridGeometry.setAttribute('position',new THREE.Float32BufferAttribute(gridPoints,3));
    this.flatGrid = new THREE.LineSegments(gridGeometry,new THREE.LineBasicMaterial({color:0xcac6bd,transparent:true,opacity:0.12,depthWrite:false}));
    this.flatGrid.visible = false; this.scene.add(this.flatGrid);
    this.country = new THREE.Group(); this.province = new THREE.Group(); this.city = new THREE.Group();
    this.markers = new THREE.Group(); this.labels = new THREE.Group();
    this.scene.add(this.country, this.province, this.city, this.markers, this.labels);
    this.raycaster = new THREE.Raycaster(); this.pointer = new THREE.Vector2();
    this.pickTargets = [];
    this.reset();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(viewport);
    let down;
    viewport.addEventListener('pointerdown', event => { down = [event.clientX, event.clientY]; });
    viewport.addEventListener('pointerup', event => {
      if (!down || Math.hypot(event.clientX-down[0], event.clientY-down[1]) > 7) return;
      const box = this.renderer.domElement.getBoundingClientRect();
      this.pointer.set((event.clientX-box.left)/box.width*2-1, -(event.clientY-box.top)/box.height*2+1);
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hit = this.raycaster.intersectObjects(this.pickTargets)[0];
      if (hit && this.hitIsVisible(hit)) selectCity(hit.object.userData.cityId);
    });
    this.renderer.domElement.addEventListener('pointermove', event => {
      if (event.buttons || event.pointerType === 'touch') return;
      const box = this.renderer.domElement.getBoundingClientRect();
      this.pointer.set((event.clientX-box.left)/box.width*2-1,-(event.clientY-box.top)/box.height*2+1);
      this.raycaster.setFromCamera(this.pointer,this.camera);
      const hit = this.raycaster.intersectObjects(this.pickTargets)[0];
      if (hit && this.hitIsVisible(hit)) {
        clearTimeout(this.hoverTimer); this.hoverTimer = null;
        this.hoveredId = hit.object.userData.cityId;
        this.renderer.domElement.style.cursor = 'pointer';
      } else {
        this.renderer.domElement.style.cursor = '';
        this.hideHoverSoon();
      }
    });
    this.renderer.domElement.addEventListener('pointerleave', () => this.hideHoverSoon());
    this.renderer.domElement.addEventListener('keydown', event => {
      if (event.key === '+' || event.key === '=') this.zoom(0.85);
      else if (event.key === '-') this.zoom(1.18);
      else if (event.key === 'Home') this.reset();
      else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
        if (this.mode === 'flat') {
          const step = 0.12/this.camera.zoom;
          const delta = new THREE.Vector3(event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0,event.key === 'ArrowUp' ? step : event.key === 'ArrowDown' ? -step : 0,0);
          this.camera.position.add(delta); this.controls.target.add(delta);
        } else {
          const spherical = new THREE.Spherical().setFromVector3(this.camera.position);
          if (event.key === 'ArrowLeft') spherical.theta -= 0.08;
          if (event.key === 'ArrowRight') spherical.theta += 0.08;
          if (event.key === 'ArrowUp') spherical.phi -= 0.08;
          if (event.key === 'ArrowDown') spherical.phi += 0.08;
          spherical.makeSafe(); this.camera.position.setFromSpherical(spherical);
        }
      } else return;
      event.preventDefault();
    });
    let previous = 0;
    this.renderer.setAnimationLoop(now => {
      if (document.hidden || now-previous < 32) return;
      previous = now;
      this.controls.update();
      if (this.mode === 'flat') this.clampFlatView();
      this.camera.updateMatrixWorld();
      if (now-this.hdLastUpdate > 250) { this.hdLastUpdate = now; this.updateEarthDetail(); }
      this.scaleMarkers();
      this.animateMarkers(now);
      this.layoutCards();
      this.renderer.render(this.scene, this.camera);
    });
  }

  resize() {
    const { width, height } = this.viewport.getBoundingClientRect();
    const aspect = width/Math.max(1,height);
    if (this.mode === 'flat') {
      const halfWidth = Math.max(2.08,1.08*aspect);
      this.camera.left = -halfWidth; this.camera.right = halfWidth;
      this.camera.top = halfWidth/aspect; this.camera.bottom = -halfWidth/aspect;
    } else this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(devicePixelRatio,2,Math.sqrt(6_000_000/Math.max(1,width*height))));
    this.renderer.setSize(width, height);
    if (this.mode === 'flat' && this.chinaOverview) this.showChina();
  }

  reset() {
    this.controls.target.set(0,0,0);
    if (this.mode === 'flat') this.showChina();
    else this.camera.position.copy(vector(108,30,3.5));
    this.controls.update();
  }

  zoom(factor) {
    this.chinaOverview = false;
    if (this.mode === 'flat') { this.camera.zoom = THREE.MathUtils.clamp(this.camera.zoom/factor,1,9); this.camera.updateProjectionMatrix(); this.controls.update(); }
    else this.camera.position.setLength(THREE.MathUtils.clamp(this.camera.position.length()*factor,1.25,6));
  }

  focus(city) {
    this.chinaOverview = false;
    if (this.mode === 'flat') {
      const center = this.location(city.longitude,city.latitude,1);
      this.camera.position.set(center.x,center.y,3); this.controls.target.set(center.x,center.y,0);
      this.camera.zoom = 3.8; this.camera.updateProjectionMatrix(); this.controls.update(); this.clampFlatView();
    } else { this.camera.position.copy(vector(city.longitude,city.latitude,2.45)); this.controls.update(); }
    this.camera.updateMatrixWorld();
  }

  location(lon,lat,radius=1) {
    return this.mode === 'flat' ? new THREE.Vector3(lon/90,lat/90,(radius-1)*0.3) : vector(lon,lat,radius);
  }

  showChina() {
    // 适配中国大陆、省界及周边海域；窄屏按东西跨度完整容纳。
    this.chinaOverview = true;
    const center = new THREE.Vector3(104/90,35/90,0);
    this.camera.position.set(center.x,center.y,3); this.controls.target.copy(center);
    this.camera.zoom = THREE.MathUtils.clamp(Math.min((this.camera.right-this.camera.left)/(78/90),(this.camera.top-this.camera.bottom)/(49/90)),1,9);
    this.camera.updateProjectionMatrix(); this.controls.update(); this.clampFlatView();
  }

  unitsPerPixel(position) {
    const height = Math.max(1,this.viewport.clientHeight);
    if (this.mode === 'flat') return (this.camera.top-this.camera.bottom)/(this.camera.zoom*height);
    const depth = -position.clone().applyMatrix4(this.camera.matrixWorldInverse).z;
    return 2*Math.max(0.1,depth)*Math.tan(this.camera.fov*rad/2)/height;
  }

  scaleMarkers() {
    for (const marker of this.markers.children) {
      const units = this.unitsPerPixel(marker.position);
      marker.scale.setScalar(units*marker.userData.pixelRadius/marker.userData.baseRadius*(1+0.2*(this.nightMix ?? 0)));
    }
  }

  animateMarkers(now) {
    const night = this.nightMix ?? 0;
    for (const marker of this.markers.children) {
      const {glow,ring,baseRadius,phase} = marker.userData;
      if (!glow || !ring) continue;
      const breath = reducedMotion ? 0.5 : (1+Math.sin(now*Math.PI*2/3400+phase))/2;
      glow.material.opacity = 0.2+breath*0.18+night*0.22;
      glow.scale.setScalar(baseRadius*(7.2+breath*0.9+night*0.6));
      ring.material.opacity = 0.3+breath*0.18+night*0.32;
      ring.scale.setScalar(0.98+breath*0.07);
    }
  }

  styleMarkers() {
    const night = this.nightMix ?? 0;
    const palette = {
      dot:new THREE.Color(0x79cfff).lerp(new THREE.Color(0xc1eaff),night),
      ring:new THREE.Color(0x5ac8ff).lerp(new THREE.Color(0x80d8ff),night),
      glow:new THREE.Color(0x48bfff).lerp(new THREE.Color(0x48bfff),night),
      pin:new THREE.Color(0xffce7b).lerp(new THREE.Color(0xc7a6ff),night),
      pinDot:new THREE.Color(0xffe1a3).lerp(new THREE.Color(0xe3ccff),night),
      pinGlow:new THREE.Color(0xffd18a).lerp(new THREE.Color(0xb694f2),night),
    };
    for (const marker of this.markers.children) {
      const {dot,ring,glow,pinned,pinMeshes} = marker.userData;
      dot.material.color.copy(pinned ? palette.pinDot : palette.dot);
      marker.userData.contrastRing.material.opacity = night*0.94;
      marker.userData.contrastRing.visible = night > 0;
      ring.material.color.copy(pinned ? palette.pin : palette.ring);
      glow.material.color.copy(pinned ? palette.pinGlow : palette.glow);
      for (const mesh of pinMeshes) mesh.material.color.copy(palette.pin);
    }
    // 卡片控件/连线保持香槟色，定位点单独跟随昼夜配色。
    document.documentElement.style.setProperty('--player-marker-color','#d7bc7d');
    document.documentElement.style.setProperty('--player-pin-color','#ead4a5');
  }

  markerGlowTexture() {
    if (!this.markerGlowCanvas) {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64;
      const context = canvas.getContext('2d');
      const gradient = context.createRadialGradient(32,32,1,32,32,32);
      gradient.addColorStop(0,'rgba(255,255,255,.9)');
      gradient.addColorStop(0.2,'rgba(255,255,255,.55)');
      gradient.addColorStop(0.5,'rgba(255,255,255,.12)');
      gradient.addColorStop(1,'rgba(255,255,255,0)');
      context.fillStyle = gradient; context.fillRect(0,0,64,64);
      this.markerGlowCanvas = canvas;
    }
    return new THREE.CanvasTexture(this.markerGlowCanvas);
  }

  hitIsVisible(hit) { return this.mode === 'flat' || hit.point.dot(this.camera.position.clone().sub(hit.point)) > 0; }

  configureControls() {
    this.controls = new OrbitControls(this.camera,this.renderer.domElement);
    const flat = this.mode === 'flat';
    this.controls.enableDamping = !flat && !reducedMotion;
    this.controls.enablePan = flat; this.controls.enableRotate = !flat;
    this.controls.minDistance = 1.25; this.controls.maxDistance = 6;
    this.controls.minZoom = 1; this.controls.maxZoom = 9;
    this.controls.rotateSpeed = 0.55; this.controls.zoomSpeed = 0.7; this.controls.panSpeed = flat ? 1 : 0.8;
    this.controls.autoRotateSpeed = 0.35;
    this.controls.minPolarAngle = flat ? 0 : 0.1; this.controls.maxPolarAngle = flat ? Math.PI : Math.PI-0.1;
    if (flat) { this.controls.mouseButtons.LEFT = THREE.MOUSE.PAN; this.controls.touches.ONE = THREE.TOUCH.PAN; }
    this.controls.addEventListener('start', () => { this.chinaOverview = false; this.hoveredId = null; clearTimeout(this.hoverTimer); this.hoverTimer = null; });
  }

  clampFlatView() {
    // 限制视野中心，不要求整张视口都在底图内；全图/竖屏也保留平移空间。
    const xLimit = 2;
    const yLimit = 1;
    const nextX = THREE.MathUtils.clamp(this.controls.target.x,-xLimit,xLimit);
    const nextY = THREE.MathUtils.clamp(this.controls.target.y,-yLimit,yLimit);
    this.camera.position.x += nextX-this.controls.target.x; this.camera.position.y += nextY-this.controls.target.y;
    this.controls.target.set(nextX,nextY,0);
  }

  setMode(mode) {
    if (!['globe','flat'].includes(mode)) return;
    if (mode !== this.mode) {
      this.views[this.mode] = {position:this.camera.position.clone(),target:this.controls.target.clone(),zoom:this.camera.zoom,autoRotate:this.controls.autoRotate,chinaOverview:this.chinaOverview};
      this.controls.dispose(); this.mode = mode; this.hoveredId = null;
      clearTimeout(this.hoverTimer); this.hoverTimer = null;
      this.camera = mode === 'flat' ? new THREE.OrthographicCamera(-2.1,2.1,1.1,-1.1,0.1,100) : new THREE.PerspectiveCamera(39,1,0.1,100);
      this.configureControls(); this.resize();
      const prior = this.views[mode];
      if (prior) { this.chinaOverview = prior.chinaOverview; this.camera.position.copy(prior.position); this.camera.zoom = prior.zoom; this.controls.target.copy(prior.target); this.controls.autoRotate = mode === 'globe' && prior.autoRotate; this.camera.updateProjectionMatrix(); this.controls.update(); if (mode === 'flat' && this.chinaOverview) this.showChina(); }
      else this.reset();
      this.earth.visible = mode === 'globe'; this.atmosphere.visible = mode === 'globe';
      this.flatEarth.visible = mode === 'flat'; this.flatGrid.visible = mode === 'flat';
      for (const tile of this.hdTiles.values()) {
        tile.flat.visible = mode === 'flat'; tile.sphere.visible = mode === 'globe';
      }
      this.hdLastUpdate = 0;
      for (const group of [this.country,this.province,this.city]) {
        const boundary = group.userData.boundary;
        if (boundary) this.drawBoundaries(boundary.data,group,boundary.color,boundary.opacity,boundary.radius);
      }
      this.updateMarkers(this.markerCities);
      const city = this.cards.find(item => item.city.id === selected)?.city;
      if (city) this.focus(city);
    }
    this.viewport.parentElement.dataset.mode = mode;
    this.renderer.domElement.setAttribute('aria-label',mode === 'flat' ? '平铺世界地图：拖动平移，滚轮缩放，点击城市光点查看玩家' : '三维地球：拖动旋转，滚轮缩放，点击城市光点查看玩家');
    if (this.nightSphere) {
      this.nightSphere.visible = mode === 'globe'; this.nightFlat.visible = mode === 'flat';
    }
    this.setTimeStyle(this.nightMix ?? 0);
    this.camera.updateMatrixWorld(); this.layoutCards();
    document.querySelectorAll('[data-map-mode]').forEach(button => button.setAttribute('aria-pressed',String(button.dataset.mapMode === mode)));
  }

  hideHoverSoon() {
    if (this.hoverTimer) return;
    this.hoverTimer = setTimeout(() => { this.hoveredId = null; this.hoverTimer = null; },250);
  }

  createCityCard(city) {
    const card = node('article','map-player-card');
    card.id = `city-details-${city.id}`; card.hidden = true;
    card.setAttribute('aria-label',`${city.city}的在线玩家`); card.dataset.cityId = city.id;
    const bar = node('div','map-card-bar');
    const heading = node('button','map-card-heading'); heading.type = 'button';
    heading.setAttribute('aria-label',`定位${city.city}的玩家`);
    heading.append(node('span','',city.city),node('small','',`${city.players.length} 人`));
    heading.onclick = () => selectCity(city.id);
    const close = node('button','map-card-close','×'); close.type = 'button';
    close.setAttribute('aria-label','关闭玩家卡片');
    close.onclick = () => { selected = null; this.hoveredId = null; clearTimeout(this.hoverTimer); this.hoverTimer = null; renderList(); };
    bar.append(heading,close); card.append(bar,node('div','map-card-location',`${city.country} · ${city.region} · IP 城市定位`));
    const show = () => { clearTimeout(this.hoverTimer); this.hoverTimer = null; this.hoveredId = city.id; this.layoutCards(); };
    card.addEventListener('pointerenter',show); card.addEventListener('focusin',show);
    card.addEventListener('pointerleave',() => this.hideHoverSoon());
    card.addEventListener('focusout',() => this.hideHoverSoon());
    const players = node('div','map-card-players'), clocks = [];
    for (const player of city.players) {
      const row = node('div','map-card-player'), details = node('div','map-card-details');
      const person = node('button','map-card-person'); person.type = 'button';
      person.setAttribute('aria-label',`在地图上查看${player.name}`);
      const text = node('span','map-card-name'); text.append(node('b','',player.name),node('small','',displayStatus(player)));
      text.title = `${player.name} · ${displayStatus(player)}`;
      person.append(text); person.onclick = () => selectCity(city.id);
      const stats=profileStats(player);
      details.append(person,stats);
      if (player.game) {
        const game = node('div','map-card-game');
        const info = node('span','',`${player.game.role==='observer'?'观战':'对局'} · ${player.game.title}`);
        const clock = node('time','',gameTime(player.game));
        game.append(info,clock); clocks.push({id:String(player.id),element:clock});
        game.title = `${player.game.humanCount} 位玩家 · ${player.game.computerCount} 台电脑`;
        details.append(game);
      }
      row.append(avatarNode(player),details,pinButton(player,city)); players.append(row);
      if (player.game) {
        row.classList.add('has-game-link');
        const href=sandboxHref(player.game);
        const link=node(href?'a':'button','map-card-sandbox','沙盘战况');
        if(href){
          link.href=href;link.target='_blank';link.rel='noopener noreferrer';
          link.setAttribute('aria-label',`查看${player.name}所在对局的沙盘战况`);
          link.title='在新标签页打开本局直播沙盘';
          link.addEventListener('click',event=>event.stopPropagation());
        } else {
          link.type='button';link.disabled=true;link.title='当前对局暂未取得直播沙盘轮次';
        }
        stats.append(link);
      }
    }
    card.append(players,node('div','map-card-tip','悬停查看 · 点按固定 · 图钉标记所在地')); this.cardLayer.append(card);
    const mini = node('button','map-mini-card'); mini.type = 'button'; mini.hidden = true;
    mini.dataset.cityId = city.id; mini.dataset.cityName = city.city; mini.setAttribute('aria-controls',card.id); mini.setAttribute('aria-expanded','false');
    mini.setAttribute('aria-label',`${city.city}：${city.players.map(player=>player.name).join('、')}，查看玩家详情`);
    const avatars = node('span','map-mini-avatars');
    city.players.slice(0,3).forEach(player=>avatars.append(avatarNode(player,true)));
    const copy = node('span','map-mini-copy'), title = node('span','map-mini-heading');
    title.append(node('b','',city.players.length===1?city.players[0].name:city.city),node('small','',city.players.length===1?city.city:`${city.players.length} 人`));
    const presence = cityPresence(city), summary = node('span','map-mini-summary',presence.text);
    mini.classList.toggle('is-playing',presence.playing); copy.append(title,summary); mini.append(avatars,copy);
    mini.addEventListener('pointerenter',event=>{if(event.pointerType!=='touch'&&!event.buttons)show();});
    mini.addEventListener('pointerleave',() => this.hideHoverSoon());
    mini.addEventListener('focusin',show); mini.addEventListener('focusout',() => this.hideHoverSoon());
    mini.onclick = event => {
      event.stopPropagation();
      if(selected===city.id){selected=null;this.hoveredId=null;this.layoutCards();}
      else selectCity(city.id,false);
    };
    this.miniLayer.append(mini);
    const line = document.createElementNS('http://www.w3.org/2000/svg','line');
    const miniLines=(city.locations||[city]).map(()=>{const element=document.createElementNS(line.namespaceURI,'line');element.style.display='none';element.setAttribute('class','mini-leader');return element;});
    line.style.display = 'none'; line.setAttribute('class',cityPinned(city)?'pinned-leader':'');
    this.leaders.append(...miniLines,line);
    return {city,card,mini,line,miniLines,summary,clocks,anchor:this.location(city.longitude,city.latitude,1.016),signature:cityCardSignature(city,isPinned)};
  }

  updateCards(cities) {
    const previous = new Map(this.cards.map(item=>[item.city.id,item]));
    this.cards = groupCityCards(cities).map(city=>{
      let item=previous.get(city.id); previous.delete(city.id);
      const signature=cityCardSignature(city,isPinned);
      if(item&&item.signature!==signature){for(const element of [item.card,item.mini,item.line,...item.miniLines])element.remove();item=null;}
      if(!item)item=this.createCityCard(city);
      item.city=city; item.anchor=this.location(city.longitude,city.latitude,1.016);
      return item;
    });
    for(const item of previous.values())for(const element of [item.card,item.mini,item.line,...item.miniLines])element.remove();
    if(this.hoveredId&&!this.cards.some(item=>item.city.id===this.hoveredId))this.hoveredId=null;
    this.lastHudTextAt=-Infinity; this.layoutCards();
  }

  layoutCards() {
    const width=this.viewport.clientWidth,height=this.viewport.clientHeight;
    const rect=this.viewport.getBoundingClientRect(),panel=this.viewport.parentElement.getBoundingClientRect();
    const minX=Math.max(10,panel.left-rect.left+10);
    let maxX=Math.min(width-10,panel.right-rect.left-10);
    if(innerWidth>700&&!$('player-sidebar').hidden)maxX=Math.min(maxX,$('player-sidebar').getBoundingClientRect().left-rect.left-12);
    const minY=Math.max(12,document.querySelector('.site-header').getBoundingClientRect().bottom-rect.top+12);
    const maxY=Math.max(minY+80,Math.min(height-20,document.querySelector('.projection-switch').getBoundingClientRect().top-rect.top-10));
    const active=this.hoveredId||selected,now=performance.now();
    if(now-this.lastHudTextAt>=1000){
      this.lastHudTextAt=now;
      for(const item of this.cards){
        const presence=cityPresence(item.city);
        if(item.summary.textContent!==presence.text){if(item.summary.textContent.length!==presence.text.length)item.miniSize=null;item.summary.textContent=presence.text;}
        item.mini.classList.toggle('is-playing',presence.playing);
        for(const clock of item.clocks){const player=item.city.players.find(player=>String(player.id)===clock.id);if(player?.game)clock.element.textContent=gameTime(player.game);}
      }
    }
    const placed=[];
    const reservedPoints=this.markerCities.map(city=>{
      const anchor=this.location(city.longitude,city.latitude,1.016),point=anchor.clone().project(this.camera);
      const facing=anchor.clone().normalize().dot(this.camera.position.clone().sub(anchor));
      return {x:(point.x+1)*width/2,y:(1-point.y)*height/2,visible:(this.mode==='flat'||facing>.08)&&point.z>=-1&&point.z<=1};
    }).filter(point=>point.visible&&point.x>=minX-10&&point.x<=maxX+10&&point.y>=minY-10&&point.y<=maxY+10);
    const coversMarker=box=>reservedPoints.some(point=>point.x>=box.left-9&&point.x<=box.right+9&&point.y>=box.top-9&&point.y<=box.bottom+9);
    const overlaps=box=>placed.some(other=>box.left<other.right+6&&box.right>other.left-6&&box.top<other.bottom+6&&box.bottom>other.top-6);
    const score=item=>Number(item.city.id===active)*100+Number(cityPinned(item.city))*20+Number(item.city.players.some(player=>player.game?.role==='player'))*10;
    const ordered=[...this.cards].sort((a,b)=>score(b)-score(a));
    for(const item of ordered){
      const {anchor,card,mini,line,miniLines}=item;
      card.classList.toggle('is-selected',item.city.id===selected);card.classList.toggle('has-pin',cityPinned(item.city));
      const point=anchor.clone().project(this.camera),facing=anchor.clone().normalize().dot(this.camera.position.clone().sub(anchor));
      const ax=(point.x+1)*width/2,ay=(1-point.y)*height/2;
      const previousScreen=item.screen,previousBox=item.miniBox;
      item.screen=null;item.miniBox=null;
      if((this.mode!=='flat'&&facing<=.08)||point.z< -1||point.z>1||ax<minX-20||ax>maxX+20||ay<minY-20||ay>maxY+20){
        mini.hidden=card.hidden=true;line.style.display='none';miniLines.forEach(element=>element.style.display='none');continue;
      }
      item.screen={ax,ay};mini.hidden=false;
      if(!item.miniSize||item.measuredWidth!==width){item.miniSize={w:mini.offsetWidth,h:mini.offsetHeight};item.measuredWidth=width;}
      const {w,h}=item.miniSize;
      const candidates=[];
      if(item.city.id===active&&previousScreen&&previousBox){
        const x=Math.max(minX,Math.min(maxX-w,previousBox.left+ax-previousScreen.ax));
        const y=Math.max(minY,Math.min(maxY-h,previousBox.top+ay-previousScreen.ay));
        candidates.push({left:x,right:x+w,top:y,bottom:y+h});
      }
      for(const dy of [-h/2,-h-16,16,-2*h-24,h+24,-3*h-30,2*h+30])for(const dx of [16,-w-16]){
        const x=Math.max(minX,Math.min(maxX-w,ax+dx)),y=Math.max(minY,Math.min(maxY-h,ay+dy));
        candidates.push({left:x,right:x+w,top:y,bottom:y+h});
      }
      const box=candidates.find(box=>box.right<=maxX&&box.bottom<=maxY&&!overlaps(box)&&!coversMarker(box));
      if(!box){mini.hidden=true;miniLines.forEach(element=>element.style.display='none');continue;}
      placed.push(box);item.miniBox=box;
      const transform=`translate(${Math.round(box.left)}px,${Math.round(box.top)}px)`;
      if(mini.style.transform!==transform)mini.style.transform=transform;
      miniLines.forEach((element,index)=>{
        const location=item.city.locations[index],anchor=this.location(location.longitude,location.latitude,1.016);
        const point=anchor.clone().project(this.camera),facing=anchor.clone().normalize().dot(this.camera.position.clone().sub(anchor));
        if((this.mode!=='flat'&&facing<=.08)||point.z< -1||point.z>1){element.style.display='none';return;}
        const x=(point.x+1)*width/2,y=(1-point.y)*height/2;
        element.style.display='';
        for(const [name,value] of Object.entries({x1:x,y1:y,x2:Math.max(box.left,Math.min(box.right,x)),y2:Math.max(box.top,Math.min(box.bottom,y))}))element.setAttribute(name,String(Math.round(value)));
      });
    }
    for(const item of this.cards){
      const {card,mini,line,screen,miniBox}=item;
      const show=item.city.id===active&&screen;
      if(mini.getAttribute('aria-expanded')!==String(Boolean(show)))mini.setAttribute('aria-expanded',String(Boolean(show)));
      if(!show){card.hidden=true;line.style.display='none';continue;}
      const {ax,ay}=screen;card.hidden=false;
      card.style.maxHeight=`${Math.max(80,maxY-minY)}px`;
      const w=card.offsetWidth,h=card.offsetHeight;
      let x=Math.max(minX,Math.min(maxX-w,miniBox?miniBox.left:ax+16));
      let y=miniBox?miniBox.top-h-10:ay-h-14;
      if(y<minY)y=miniBox?miniBox.bottom+10:ay+16;
      y=Math.max(minY,Math.min(maxY-h,y));
      card.style.transform=`translate(${Math.round(x)}px,${Math.round(y)}px)`;line.style.display='';
      for(const [name,value] of Object.entries({x1:ax,y1:ay,x2:Math.max(x,Math.min(x+w,ax)),y2:Math.max(y,Math.min(y+h,ay))}))line.setAttribute(name,String(Math.round(value)));
    }
  }

  async texture() {
    if (!this.texturesEnabled || this.textureLoading || this.earth.material.map) return;
    this.textureLoading = true;
    try {
      const manifest = await getJSON('data/earth-hd.json');
      const texture = await new THREE.TextureLoader().loadAsync(manifest.base);
      this.configureEarthTexture(texture);
      this.applyEarthTexture(texture);
      this.hdManifest = manifest;
      this.hdLastUpdate = 0;
    } catch {
      try {
        this.applyEarthTexture(this.configureEarthTexture(await new THREE.TextureLoader().loadAsync('data/earth.jpg')));
        if (this.texturesEnabled) $('map-message').textContent = '高清影像暂不可用，已显示普通底图。';
      } catch { if (this.texturesEnabled) $('map-message').textContent = '地球纹理加载失败，行政区划和玩家位置仍可使用。'; }
    } finally { this.textureLoading = false; }
  }

  setTexturesEnabled(enabled) {
    this.texturesEnabled = texturesEnabled = enabled;
    document.documentElement.dataset.mapTextures = String(enabled);
    if (!enabled) {
      // 停止细节调度并回收已解码分块，进行中的请求结束后也不会重新显示。
      for (const detail of [this,this.nightDetail]) {
        detail.hdWanted.clear();
        for (const tile of detail.hdTiles.values()) {
          this.scene.remove(tile.flat,tile.sphere);
          tile.flat.geometry.dispose();tile.sphere.geometry.dispose();
          tile.flat.material.dispose();tile.sphere.material.dispose();tile.texture.dispose();
        }
        detail.hdTiles.clear();
      }
      this.syncNightCoverage();
    } else this.texture();
    this.hdLastUpdate = 0;
    this.setTimeStyle(this.nightMix ?? 0);
    if (embedded) parent.postMessage({type:'world-map-textures',enabled},location.origin);
  }

  styleBoundaries() {
    const outlineOpacity=[0.66,0.4,0.25];
    [this.country,this.province,this.city].forEach((group,index)=>{
      const boundary=group.userData.boundary;
      if (!boundary) return;
      for (const line of group.children) {
        line.material.color.set(this.texturesEnabled?boundary.color:0xc9c2af);
        line.material.opacity=this.texturesEnabled?boundary.opacity*(1-(this.nightMix ?? 0)*0.54):outlineOpacity[index]*(1-(this.nightMix ?? 0)*0.12);
      }
    });
  }

  applyMapAppearance() {
    const imagery=this.texturesEnabled,flat=this.mode==='flat',night=(this.nightMix ?? 0)>0;
    this.earth.visible=imagery&&!flat;this.flatEarth.visible=imagery&&flat;
    this.outlineSphere.visible=!imagery&&!flat;this.outlineFlat.visible=!imagery&&flat;
    this.flatGrid.visible=imagery&&flat;
    // 轮廓球面保留深度遮挡，背面的国界与玩家不会透到正面。
    this.atmosphere.visible=imagery&&!flat;
    for (const tile of this.hdTiles.values()) {tile.flat.visible=imagery&&flat;tile.sphere.visible=imagery&&!flat;}
    if (this.nightSphere) {this.nightFlat.visible=imagery&&flat&&night;this.nightSphere.visible=imagery&&!flat&&night;}
    for (const tile of this.nightDetail.hdTiles.values()) {tile.flat.visible=imagery&&flat&&night;tile.sphere.visible=imagery&&!flat&&night;}
    for (const mesh of [this.outlineFlat,this.outlineSphere]) mesh.material.uniforms.nightMix.value=this.nightMix ?? 0;
    this.styleBoundaries();
  }

  configureEarthTexture(texture) {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(8,this.renderer.capabilities.getMaxAnisotropy());
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    return texture;
  }

  applyEarthTexture(texture) {
    this.earth.material.map = texture; this.earth.material.color.set(0xa4c4d2); this.earth.material.needsUpdate = true;
    this.flatEarth.material.map = texture; this.flatEarth.material.color.set(0xb6ceda); this.flatEarth.material.needsUpdate = true;
    this.setTimeStyle(this.nightMix ?? 0);
  }

  setTimeStyle(night) {
    this.nightMix = night;
    const strength = this.nightTexture ? night : 0;
    const globeColor = new THREE.Color(0xa4c4d2).lerp(new THREE.Color(0x3b5276),night * 0.65);
    const flatColor = new THREE.Color(0xb6ceda).lerp(new THREE.Color(0x3b5276),night * 0.65);
    this.earth.material.color.copy(globeColor); this.flatEarth.material.color.copy(flatColor);
    for (const tile of this.hdTiles.values()) {
      tile.sphere.material.color.copy(globeColor); tile.flat.material.color.copy(flatColor);
    }
    if (this.nightSphere) {
      this.nightSphere.material.uniforms.nightOpacity.value = strength;
      this.nightFlat.material.uniforms.nightOpacity.value = strength;
      this.nightSphere.visible = this.mode === 'globe' && night > 0;
      this.nightFlat.visible = this.mode === 'flat' && night > 0;
    }
    for (const tile of this.nightDetail.hdTiles.values()) {
      tile.sphere.material.uniforms.nightOpacity.value = strength;
      tile.flat.material.uniforms.nightOpacity.value = strength;
      tile.sphere.visible = this.mode === 'globe' && night > 0;
      tile.flat.visible = this.mode === 'flat' && night > 0;
    }
    this.styleMarkers();
    this.flatGrid.material.opacity = 0.12 - night*0.085;
    this.atmosphere.material.uniforms.glow.value.set(night > 0.5 ? 0xaea8b8 : 0xb9b2a4);
    this.applyMapAppearance();
    if (this.texturesEnabled && night > 0 && !this.nightTexture && !this.nightLoading && !this.nightFailed) this.loadNightTexture();
  }

  async loadNightTexture() {
    this.nightLoading = true;
    try {
      let image = 'data/earth-night.jpg';
      try { this.nightManifest = await getJSON('data/earth-night-hd.json'); image = this.nightManifest.base; }
      catch { /* 高清清单故障时沿用旧完整夜景，仍有发光样式。 */ }
      try { this.nightTexture = this.configureEarthTexture(await new THREE.TextureLoader().loadAsync(image)); }
      catch {
        this.nightManifest = null;
        this.nightTexture = this.configureEarthTexture(await new THREE.TextureLoader().loadAsync('data/earth-night.jpg'));
      }
      const material = () => nightMaterial(this.nightTexture);
      this.nightSphere = new THREE.Mesh(new THREE.SphereGeometry(1.0007,160,96),material());
      this.nightFlat = new THREE.Mesh(new THREE.PlaneGeometry(4,2),material());
      this.nightFlat.position.z = 0.00025;
      for (const mesh of [this.nightSphere,this.nightFlat]) mesh.renderOrder = -1;
      this.nightSphere.visible = this.mode === 'globe'; this.nightFlat.visible = this.mode === 'flat';
      this.scene.add(this.nightSphere,this.nightFlat);
      document.documentElement.dataset.nightTexture = 'ready';
      document.documentElement.dataset.nightDetail = this.nightManifest ? 'available' : 'fallback';
      this.hdLastUpdate = 0;
      this.setTimeStyle(this.nightMix);
    } catch {
      this.nightFailed = true;
      document.documentElement.dataset.nightTexture = 'unavailable';
      $('map-time-style').title = '夜景影像暂不可用，已使用暗色地形；玩家和行政区划仍可正常查看。';
    } finally { this.nightLoading = false; }
  }

  syncNightCoverage() {
    if (!this.nightSphere) return;
    const entries = [...this.nightDetail.hdTiles.values()].slice(0,6);
    for (const mesh of [this.nightSphere,this.nightFlat]) {
      const uniforms = mesh.material.uniforms;
      uniforms.detailCount.value = entries.length;
      entries.forEach((entry,index) => {
        const tile = entry.bounds;
        uniforms.detailBounds.value[index].set((tile.west+180)/360,(tile.south+90)/180,(tile.east+180)/360,(tile.north+90)/180);
      });
    }
    document.documentElement.dataset.nightTiles = String(entries.length);
  }

  updateEarthDetail(night = false) {
    if (!this.texturesEnabled) return;
    if (!night && this.nightMix > 0) this.updateEarthDetail(true);
    const detail = night ? this.nightDetail : this;
    const manifest = night ? this.nightManifest : this.hdManifest;
    if (!manifest) return;
    const width = this.viewport.clientWidth,height = this.viewport.clientHeight;
    const candidates = [];
    for (const tile of manifest.tiles) {
      const center = this.location((tile.west+tile.east)/2,(tile.north+tile.south)/2,1);
      if (this.mode === 'globe' && center.clone().normalize().dot(this.camera.position.clone().sub(center)) < -0.08) continue;
      const samples = [];
      for (const lon of [tile.west,(tile.west+tile.east)/2,tile.east]) for (const lat of [tile.south,(tile.south+tile.north)/2,tile.north]) {
        const point = this.location(lon,lat,1).project(this.camera);
        if (point.z >= -1 && point.z <= 1) samples.push({x:(point.x+1)*width/2,y:(1-point.y)*height/2});
      }
      if (!samples.length) continue;
      const left = Math.min(...samples.map(p=>p.x)),right = Math.max(...samples.map(p=>p.x));
      const top = Math.min(...samples.map(p=>p.y)),bottom = Math.max(...samples.map(p=>p.y));
      if (right < 0 || left > width || bottom < 0 || top > height || Math.max(right-left,bottom-top)*this.renderer.getPixelRatio() < 180) continue;
      const projected = center.clone().project(this.camera);
      const cost = Math.hypot(projected.x,projected.y)*100 + (this.mode === 'globe' ? this.camera.position.distanceTo(center)*5 : 0);
      candidates.push({tile,cost});
    }
    // 完全入夜后只保留少量日间细节作为故障回退，给夜光纹理腾出显存。
    const dark = this.nightMix >= 0.99;
    const limit = width < 700 ? (night ? 2 : dark ? 1 : 4) : (night ? 4 : dark ? 2 : 8);
    const wanted = candidates.sort((a,b)=>a.cost-b.cost).slice(0,limit).map(entry=>entry.tile);
    detail.hdWanted = new Set(wanted.map(tile=>tile.id));
    for (const tile of wanted) {
      const cached = detail.hdTiles.get(tile.id);
      if (cached) cached.lastUsed = performance.now();
      else if (detail.hdLoading < 2 && !detail.hdPending?.has(tile.id)) this.loadEarthTile(tile,night);
    }
    const stale = [...detail.hdTiles].filter(([id])=>!detail.hdWanted.has(id)).sort((a,b)=>a[1].lastUsed-b[1].lastUsed);
    while (detail.hdTiles.size > limit+(night || dark ? 1 : 2) && stale.length) {
      const [id,tile] = stale.shift();
      this.scene.remove(tile.flat,tile.sphere); tile.flat.geometry.dispose(); tile.sphere.geometry.dispose();
      tile.texture.dispose(); tile.flat.material.dispose(); tile.sphere.material.dispose(); detail.hdTiles.delete(id);
    }
    if (night) this.syncNightCoverage();
  }

  async loadEarthTile(tile, night = false) {
    const detail = night ? this.nightDetail : this;
    const manifest = night ? this.nightManifest : this.hdManifest;
    detail.hdPending ??= new Set(); detail.hdPending.add(tile.id); detail.hdLoading++;
    try {
      const texture = this.configureEarthTexture(await new THREE.TextureLoader().loadAsync(tile.url));
      if (!this.texturesEnabled || !detail.hdWanted.has(tile.id)) { texture.dispose(); return; }
      const flat = new THREE.Mesh(new THREE.PlaneGeometry((tile.east-tile.west)/90,(tile.north-tile.south)/90),night ? nightMaterial(texture,this.nightMix,tile.uvInset) : new THREE.MeshBasicMaterial({map:texture,color:0xb6ceda}));
      flat.position.set((tile.west+tile.east)/180,(tile.north+tile.south)/180,night ? 0.0003 : 0.00015);
      const sphere = new THREE.Mesh(new THREE.SphereGeometry(night ? 1.00085 : 1.00035,32,24,(tile.west+180)*rad,(tile.east-tile.west)*rad,(90-tile.north)*rad,(tile.north-tile.south)*rad),night ? nightMaterial(texture,this.nightMix,tile.uvInset) : new THREE.MeshPhongMaterial({map:texture,color:0xa4c4d2,shininess:4}));
      flat.visible = this.mode === 'flat'; sphere.visible = this.mode === 'globe';
      if (night) { flat.renderOrder = sphere.renderOrder = -0.5; }
      this.scene.add(flat,sphere);
      detail.hdTiles.set(tile.id,{flat,sphere,texture,bounds:tile,lastUsed:performance.now()});
      this.setTimeStyle(this.nightMix ?? 0);
      if (night) this.syncNightCoverage();
    } catch {
      // 个别分块不可用时本次会话跳过该块，保留完整底图，不影响定位。
      manifest.tiles = manifest.tiles.filter(item=>item.id !== tile.id);
    } finally { detail.hdLoading--; detail.hdPending.delete(tile.id); }
  }

  drawBoundaries(data, group, color, opacity, radius = 1.004) {
    group.userData.boundary = {data,color,opacity,radius};
    dispose(group);
    const positions = [];
    const appendRing = ring => {
      for (let i = 1; i < ring.length; i++) {
        const a = ring[i-1], b = ring[i];
        if (a.some(value => !Number.isFinite(value)) || b.some(value => !Number.isFinite(value))) continue;
        if (this.mode === 'flat' && Math.abs(b[0]-a[0]) > 180) continue;
        // 细分长边，避免弦线穿入球体而消失。
        const lonDelta = ((b[0]-a[0]+540)%360)-180;
        const steps = Math.max(1, Math.ceil(Math.max(Math.abs(lonDelta), Math.abs(b[1]-a[1]))/0.8));
        for (let j = 0; j < steps; j++) {
          const p = this.location(a[0]+lonDelta*j/steps, a[1]+(b[1]-a[1])*j/steps, radius);
          const q = this.location(a[0]+lonDelta*(j+1)/steps, a[1]+(b[1]-a[1])*(j+1)/steps, radius);
          positions.push(...p, ...q);
        }
      }
    };
    for (const feature of data.features || []) {
      const geometry = feature.geometry;
      if (!geometry) continue;
      if (geometry.type === 'Polygon') geometry.coordinates.forEach(appendRing);
      else if (geometry.type === 'MultiPolygon') geometry.coordinates.forEach(polygon => polygon.forEach(appendRing));
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    group.add(new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color, transparent: true, opacity:opacity*(1-(this.nightMix ?? 0)*0.54), depthWrite: false })));
    this.styleBoundaries();
  }

  updateMarkers(cities) {
    this.markerCities = cities;
    this.cityCardIds=new Map(groupCityCards(cities).flatMap(city=>city.locations.map(location=>[location.id,city.id])));
    dispose(this.markers); dispose(this.labels); this.pickTargets = [];
    for (const city of cities) {
      const cardId=this.cityCardIds.get(city.id);
      const position = this.location(city.longitude, city.latitude, 1.012);
      const size = 0.009 + Math.min(5, city.players.length)*0.002;
      const marker = new THREE.Group(); marker.position.copy(position);
      marker.userData.baseRadius = size; marker.userData.pixelRadius = 3+Math.min(5,city.players.length)*0.25;
      marker.userData.phase = parseInt(city.id.slice(0,4),16)/65535*Math.PI*2;
      this.markers.add(marker);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({map:this.markerGlowTexture(),color:cityPinned(city) ? 0xffd18a : 0x48bfff,transparent:true,opacity:0.28,depthWrite:false,blending:THREE.AdditiveBlending}));
      glow.scale.setScalar(size*7.6); marker.add(glow); marker.userData.glow = glow;
      const dot = new THREE.Mesh(new THREE.SphereGeometry(size, 12, 8), new THREE.MeshBasicMaterial({ color: 0x79cfff }));
      dot.userData.cityId = cardId;
      marker.add(dot); this.pickTargets.push(dot); marker.userData.dot = dot;
      marker.userData.pinned = cityPinned(city); marker.userData.pinMeshes = [];
      const ring = new THREE.Mesh(new THREE.RingGeometry(size*1.8, size*2.1, 32), new THREE.MeshBasicMaterial({ color: 0x5ac8ff, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }));
      ring.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1),this.mode === 'flat' ? new THREE.Vector3(0,0,1) : position.clone().normalize());
      ring.userData.cityId = cardId; marker.add(ring); this.pickTargets.push(ring);
      marker.userData.ring = ring;
      const contrastRing = new THREE.Mesh(new THREE.RingGeometry(size*1.03,size*1.45,32),new THREE.MeshBasicMaterial({color:0x080d22,transparent:true,opacity:0,side:THREE.DoubleSide,depthWrite:false}));
      contrastRing.quaternion.copy(ring.quaternion); marker.add(contrastRing); marker.userData.contrastRing = contrastRing;
      if (cityPinned(city)) {
        const direction = this.mode === 'flat' ? new THREE.Vector3(0,1,0) : position.clone().normalize();
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.003,0.002,0.085,8),new THREE.MeshBasicMaterial({color:0xffce7b}));
        stem.position.copy(direction.clone().multiplyScalar(0.043));
        stem.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),direction);
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.018,14,10),new THREE.MeshBasicMaterial({color:0xffce7b}));
        head.position.copy(direction.clone().multiplyScalar(0.092));
        for (const mesh of [stem,head]) { marker.userData.pinMeshes.push(mesh); mesh.userData.cityId = cardId; marker.add(mesh); this.pickTargets.push(mesh); }
        ring.material.color.set(0xffce7b); dot.material.color.set(0xffe1a3);
      }
      const hit = new THREE.Mesh(new THREE.SphereGeometry(size*12/marker.userData.pixelRadius, 8, 8), new THREE.MeshBasicMaterial({ visible: false }));
      hit.userData.cityId = cardId; marker.add(hit); this.pickTargets.push(hit);
    }
    this.styleMarkers();
    this.camera.updateMatrixWorld(); this.scaleMarkers();
    this.updateCards(cities);
  }
}

function matches(player, city) {
  const stateMatches = filter === 'all' || (filter === '大厅' ? ['大厅','房间内'].includes(player.status) : player.status === filter);
  return stateMatches && (!query || `${player.name} ${city?.city || ''} ${city?.region || ''} ${city?.country || ''}`.toLowerCase().includes(query));
}

function renderList() {
  if (!snapshot) return;
  const list = $('players'); list.replaceChildren(); let count = 0;
  const addPlayer = (player, city) => {
    if (!matches(player, city)) return;
    count++;
    const container = node('div',`player-row-wrap${isPinned(player) ? ' has-pin' : ''}`);
    const row = node('button', `player-row${cityCardId(city) === selected ? ' selected' : ''}`);
    row.type = 'button'; row.append(avatarNode(player));
    const info = node('div','player-info');
    info.append(node('div','player-name',player.name), node('div','player-place',city ? `${city.region} · ${city.city}` : '位置未知 · 尚未获取城市'));
    row.append(info, node('span', `state${player.status === '游戏中' ? ' playing' : ['大厅','房间内'].includes(player.status) ? ' lobby' : ''}`, player.status));
    row.setAttribute('aria-label',`${player.name}，${city?.city || '位置未知'}，${displayStatus(player)}`);
    row.onclick = () => city ? selectCity(city.id) : ($('map-message').textContent = '该玩家暂无有效公网城市定位，稍后将自动重试。');
    container.append(row,pinButton(player,city)); list.append(container);
  };
  snapshot.cities.forEach(city => city.players.forEach(player => addPlayer(player, city)));
  snapshot.unknown.forEach(player => addPlayer(player, null));
  $('list-count').textContent = String(count);
  if (!count) list.append(node('div','empty',snapshot.online ? '没有符合条件的玩家' : '此刻还没有玩家在线。\n新的心跳到来后会自动显示。'));
  const cities = snapshot.cities.map(city => ({...city,players:city.players.filter(player => matches(player,city))})).filter(city => city.players.length);
  globe?.updateMarkers(cities);
}

function cityCardId(city) { return globe?.cityCardIds?.get(city?.id)||city?.id; }

function selectCity(id, focus = true) {
  const city = groupCityCards(snapshot?.cities||[]).find(item => item.id === id || item.locations.some(location=>location.id===id));
  if (!city) return;
  if (focus && innerWidth <= 700 && !$('player-sidebar').hidden) setSidebarOpen(false);
  selected = city.id;
  if (globe) globe.hoveredId = null;
  if (focus) globe?.focus(city);
  renderList();
}

let fetching = false;
async function refresh() {
  if (fetching) return;
  fetching = true;
  clearTimeout(refreshTimer);
  try {
    snapshot = await getJSON('api/players');
    $('sidebar-count').textContent = String(snapshot.online);
    if (selected && !groupCityCards(snapshot.cities).some(city => city.id === selected)) selected = null;
    if (selected) selectCity(selected, false); else renderList();
  } catch {
    // 丢弃旧在线点，避免网络故障后继续宣称其“当前在线”。
    snapshot = null; selected = null;
    $('list-count').textContent = '0';
    $('sidebar-count').textContent = '—';
    $('players').replaceChildren(node('div','empty','暂时无法获取在线数据，将自动重试。'));
    globe?.updateMarkers([]);
  } finally {
    fetching = false;
    if (!document.hidden) refreshTimer = setTimeout(refresh,15000);
  }
}

function setSidebarOpen(open, returnFocus = false, moveFocus = true) {
  $('player-sidebar').hidden = !open;
  if (embedded) parent.postMessage({type:'world-map-sidebar',open},location.origin);
  document.body.classList.toggle('sidebar-open',open);
  $('sidebar-toggle').setAttribute('aria-expanded',String(open));
  $('sidebar-toggle').setAttribute('aria-label',open ? '收起在线玩家面板' : '展开在线玩家面板');
  if (open && moveFocus) (innerWidth <= 700 ? $('close-sidebar') : $('search')).focus({preventScroll:true});
  else if (returnFocus) $('sidebar-toggle').focus({preventScroll:true});
  globe?.layoutCards();
}

function syncTimeStyle() {
  clearTimeout(timeStyleTimer);
  const style = mapTimeStyle();
  document.documentElement.dataset.mapTime = style.phase;
  document.documentElement.style.setProperty('--night-mix',String(style.night));
  $('time-style-icon').textContent = {day:'☀',night:'☾',dawn:'◐',dusk:'◑'}[style.phase];
  $('time-style-label').textContent = `自动 · ${style.label}`;
  globe?.setTimeStyle(style.night);
  // 返回页面立即重算，后台不持续运行时钟轮询。
  if (!document.hidden) timeStyleTimer = setTimeout(syncTimeStyle,30000);
}

async function boot() {
  if (embedded) {
    document.documentElement.dataset.portalMap = 'true';
    const style = document.createElement('link'); style.rel = 'stylesheet'; style.href = '/portal-map.css'; document.head.append(style);
    window.addEventListener('message',event => {
      if (event.origin !== location.origin || event.source !== parent) return;
      if (event.data?.type === 'world-map-toggle-sidebar') setSidebarOpen($('player-sidebar').hidden);
      if (event.data?.type === 'world-map-set-textures' && typeof event.data.enabled === 'boolean') {
        try { localStorage.setItem(TEXTURE_STORAGE,String(event.data.enabled)); } catch { /* 本页仍可切换。 */ }
        globe?.setTexturesEnabled(event.data.enabled);
      }
    });
  }
  window.addEventListener('storage',event=>{if(event.key===TEXTURE_STORAGE)globe?.setTexturesEnabled(event.newValue!=='false');});
  syncTimeStyle();
  $('sidebar-toggle').onclick = () => setSidebarOpen($('player-sidebar').hidden);
  $('close-sidebar').onclick = () => setSidebarOpen(false,true);
  setSidebarOpen(true, false, false);
  $('search').oninput = event => { query = event.target.value.trim().toLowerCase(); renderList(); };
  document.querySelectorAll('[data-filter]').forEach(button => { button.onclick = () => {
    filter = button.dataset.filter;
    document.querySelectorAll('[data-filter]').forEach(item => { const active = item === button; item.classList.toggle('active',active); item.setAttribute('aria-pressed', String(active)); });
    renderList();
  }; });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    if (!$('player-sidebar').hidden) { setSidebarOpen(false,true); return; }
    selected = null; if (globe) globe.hoveredId = null; renderList();
  });
  document.addEventListener('visibilitychange', () => { clearTimeout(refreshTimer); syncTimeStyle(); if (!document.hidden) refresh(); });
  refresh();
  try {
    globe = new PlayerGlobe($('viewport'));
    globe.texture();
    globe.setMode('flat');
    if (embedded) parent.postMessage({type:'world-map-textures',enabled:globe.texturesEnabled},location.origin);
    document.querySelectorAll('[data-map-mode]').forEach(button => { button.onclick = () => globe.setMode(button.dataset.mapMode); });
    syncTimeStyle();
    $('loading').hidden = true;
    renderList();
  } catch {
    $('loading').textContent = '当前浏览器无法启用三维地图。请开启硬件加速或使用新版 Chrome / Edge；右侧在线玩家与城市列表仍可使用。';
    $('map-message').textContent = '三维渲染未启用';
  }
  const layers = await Promise.allSettled([getJSON('data/countries.geojson'),getJSON('data/china-provinces.json')]);
  if (layers[0].status === 'fulfilled') globe?.drawBoundaries(layers[0].value,globe.country,0xb6b3ad,0.27,1.003);
  if (layers[1].status === 'fulfilled') {
    const data = layers[1].value;
    globe?.drawBoundaries(data,globe.province,0xd4cec0,0.74,1.005);

  }
  if (layers.some(result => result.status === 'rejected')) $('map-message').textContent = '部分行政区划图层加载失败，请刷新重试。';
}

boot();
