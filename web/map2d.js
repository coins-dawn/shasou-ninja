// 2D の路線図（PC の右の欄の上半分）: 北が上の平面の地図で、電車のアイコンだけを走らせる（忍者は出さない）。
// 寄せた地図で電車を追いかける（欄の上から下までが、ひと駅ぶん＝約 800m）。
// 下地は OpenFreeMap（positron、地名は日本語）、線路は OSM、駅は GTFS。MapLibre GL
'use strict';
(function () {
  let tries = 0;
  const wait = () => { // MapLibre は map3d.js が別の配信元から読みなおすこともあるので、読めるまで待つ
    if (window.maplibregl) { start2d().catch((e) => console.error(e)); return; }
    if (++tries < 100) setTimeout(wait, 200);
  };
  wait();
})();

async function start2d() {
  const el = document.getElementById('map2d');
  if (!el) return;
  const m = await (await fetch('data/map.json', { cache: 'no-cache' })).json();
  const L10 = m.line10; // [緯度, 経度, 日暮里からの距離]
  const coords = L10.map((p) => [p[1], p[0]]);
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [x, y] of coords) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  const bounds = [[w, s], [e, n]];

  // OpenFreeMap の positron。地名は日本語に（無ければ元の名前）
  async function baseStyle() {
    const st = await (await fetch('https://tiles.openfreemap.org/styles/positron')).json();
    for (const l of st.layers) if (l.type === 'symbol' && l.layout && l.layout['text-field'])
      l.layout = { ...l.layout, 'text-field': ['coalesce', ['get', 'name:ja'], ['get', 'name']] };
    return st;
  }
  const map = new maplibregl.Map({
    container: 'map2d',
    style: await baseStyle(),
    bounds, fitBoundsOptions: { padding: pad() },
    interactive: false, attributionControl: { compact: true },
  });
  // 駅名を右に出すぶん、右を広くあける
  function pad() { const h = el.clientHeight || 300; return { top: Math.min(22, h * 0.07), bottom: Math.min(44, h * 0.14), left: 24, right: 110 }; } // 下は出典の表示ぶん広く
  // 欄の高さで SPAN m 見える大きさ（駅の間は 490〜1,030m、平均 800m）
  const SPAN = 800, LAT = 35.77;
  const zoomFor = () => Math.log2(40075016.686 * Math.cos(LAT * Math.PI / 180) * Math.max(100, el.clientHeight) / (512 * SPAN));
  let follow = null; // 電車の位置（読みこんだら追いかける）
  const place = () => { if (follow) map.jumpTo({ center: follow, zoom: zoomFor(), padding: { left: 0, top: 0, bottom: 0, right: Math.round(el.clientWidth * 0.3) } }); };
  const refit = () => { map.resize(); if (follow) place(); else map.fitBounds(bounds, { padding: pad(), duration: 0 }); };
  window.addEventListener('insetresize', refit);

  // 線路沿いの点を距離で引く
  function at(S) {
    let lo = 0, hi = L10.length - 1;
    S = Math.max(L10[0][2], Math.min(L10[hi][2], S));
    while (hi - lo > 1) { const k = (lo + hi) >> 1; if (L10[k][2] <= S) lo = k; else hi = k; }
    const a = L10[lo], b = L10[hi], t = (S - a[2]) / Math.max(0.01, b[2] - a[2]);
    return { p: [a[1] + (b[1] - a[1]) * t, a[0] + (b[0] - a[0]) * t], i: lo };
  }

  map.on('load', () => {
    // 路線: 通ったところは灰色、この先は路線の色
    map.addSource('done', { type: 'geojson', data: line([]) });
    map.addSource('rest', { type: 'geojson', data: line(coords) });
    map.addLayer({ id: 'rest-casing', type: 'line', source: 'rest', paint: { 'line-color': '#ffffff', 'line-width': 10 }, layout: { 'line-cap': 'round', 'line-join': 'round' } });
    map.addLayer({ id: 'rest', type: 'line', source: 'rest', paint: { 'line-color': '#d6467f', 'line-width': 6 }, layout: { 'line-cap': 'round', 'line-join': 'round' } });
    map.addLayer({ id: 'done', type: 'line', source: 'done', paint: { 'line-color': '#9a97a3', 'line-width': 6 }, layout: { 'line-cap': 'round', 'line-join': 'round' } });
    // 駅: 白い丸と、右に駅名
    map.addSource('st', { type: 'geojson', data: { type: 'FeatureCollection', features: m.stations.map(([name, lat, lon]) => ({ type: 'Feature', properties: { name }, geometry: { type: 'Point', coordinates: [lon, lat] } })) } });
    map.addLayer({ id: 'st', type: 'circle', source: 'st', paint: { 'circle-radius': 7, 'circle-color': '#ffffff', 'circle-stroke-color': '#2a2a30', 'circle-stroke-width': 2 } });
    for (const [name, lat, lon] of m.stations) {
      const lab = document.createElement('div'); lab.className = 'st2d'; lab.textContent = name;
      new maplibregl.Marker({ element: lab, anchor: 'left', offset: [16, 0] }).setLngLat([lon, lat]).addTo(map);
    }
    // 電車のアイコン（Iconify mdi:train、Apache-2.0）
    const tr = document.createElement('div'); tr.className = 'train2d';
    tr.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2c-4 0-8 .5-8 4v9.5A3.5 3.5 0 0 0 7.5 19L6 20.5v.5h2.23l2-2H14l2 2h2v-.5L16.5 19a3.5 3.5 0 0 0 3.5-3.5V6c0-3.5-3.58-4-8-4M7.5 17A1.5 1.5 0 0 1 6 15.5A1.5 1.5 0 0 1 7.5 14A1.5 1.5 0 0 1 9 15.5A1.5 1.5 0 0 1 7.5 17m3.5-7H6V6h5zm2 0V6h5v4zm3.5 7a1.5 1.5 0 0 1-1.5-1.5a1.5 1.5 0 0 1 1.5-1.5a1.5 1.5 0 0 1 1.5 1.5a1.5 1.5 0 0 1-1.5 1.5"/></svg>';
    const train = new maplibregl.Marker({ element: tr }).setLngLat(coords[0]).addTo(map);
    refit();
    // 出典（OpenFreeMap © OpenMapTiles…）は長いので、はじめは ⓘ だけにたたむ（押すと開く）
    const at0 = el.querySelector('.maplibregl-ctrl-attrib'); if (at0) at0.classList.remove('maplibregl-compact-show');

    let lastI = -1;
    function tick() {
      const st = window.trainState && window.trainState();
      if (st && !el.classList.contains('off') && el.offsetParent !== null) {
        const { p, i } = at(st.S);
        train.setLngLat(p);
        follow = p; place(); // 電車が欄の真ん中より少し左に来るよう追いかける（駅名は右に出るので）
        if (i !== lastI) { // 通ったところの線は、点が変わったときだけ引きなおす
          lastI = i;
          map.getSource('done').setData(line([...coords.slice(0, i + 1), p]));
          map.getSource('rest').setData(line([p, ...coords.slice(i + 1)]));
        }
      }
      requestAnimationFrame(tick);
    }
    tick();
  });
  function line(c) { return { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: c.length > 1 ? c : [coords[0], coords[0]] } }; }
}
