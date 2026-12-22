// Destination suggestions depend only on the already loaded, validated campus graph.
import { placeGroups } from './places.mjs';
import { hasGeo, hasLocal } from './graph.mjs';
import { $, el } from './ui.mjs';

export const normalizePlaceName = value => String(value ?? '').normalize('NFKD')
  .replace(/\p{M}/gu, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي')
  .replace(/ة/g, 'ه').replace(/ء/g, '').replace(/ـ/g, '')
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function score(place, area, query, tokens) {
  const names = [place.nameAr, place.nameEn].map(normalizePlaceName);
  if (names.includes(query)) return 0;
  if (names.some(n => n.startsWith(query))) return 1;
  if (names.some(n => n.includes(query))) return 2;
  if (tokens.every(token => names.some(n => n.includes(token)))) return 3;
  // A building name is also useful to disambiguate identically named rooms.
  const fields = [...names, ...(area.id ? [area.nameAr, area.nameEn].map(normalizePlaceName) : [])];
  return tokens.every(token => fields.some(n => n.includes(token))) ? 4 : Infinity;
}

export function searchPlaces(graph, text) {
  const query = normalizePlaceName(text);
  if (!graph || !query) return [];
  const tokens = query.split(' ');
  return placeGroups(graph).flatMap(({area, places}) => places.map(place =>
    ({ area, place, rank: score(place, area, query, tokens) })))
    .filter(hit => Number.isFinite(hit.rank)).sort((a,b) => a.rank-b.rank);
}

const LIMIT = 20;
function floorLabel(place, t) {
  if (place.floor != null && place.floor !== '') {
    if (String(place.floor).toUpperCase() === 'G') return t('searchGround');
    return t('searchFloor')(place.floor);
  }
  return hasGeo(place) && !hasLocal(place) ? t('searchOutdoor') : t('searchUnknownFloor');
}

export function createDestinationSearch({getGraph, getLanguage, t, choose}) {
  const input = $('destinationSearch'), list = $('destinationResults'), status = $('destinationSearchStatus');
  const name = n => getLanguage() === 'ar' ? n.nameAr : n.nameEn;
  const buttons = () => [...list.querySelectorAll('button')];
  function clear(focus = false) {
    input.value = '';
    list.replaceChildren();
    list.hidden = true;
    status.textContent = '';
    if (focus) input.focus();
  }
  function render() {
    input.placeholder = t('searchPlaceholder');
    input.disabled = !getGraph();
    const query = normalizePlaceName(input.value);
    if (!query || input.disabled) {
      list.replaceChildren(); list.hidden = true; status.textContent = ''; return;
    }
    const previous = document.activeElement?.dataset?.destination;
    const hits = searchPlaces(getGraph(), input.value);
    list.hidden = !hits.length;
    status.textContent = hits.length ? t('searchCount')(Math.min(LIMIT, hits.length), hits.length) : t('searchNone');
    list.replaceChildren(...hits.slice(0,LIMIT).map(({area,place}) => {
      const b = el('button', { type:'button', onclick:() => {
        clear();
        if (choose(place.id)) status.textContent = t('searchSelected')(name(place));
      }}, el('strong',{},name(place)),
      el('span',{className:'small'}, [name(area), floorLabel(place,t)].join(' · ')));
      b.dataset.destination = place.id;
      return el('li',{},b);
    }));
    if (previous) buttons().find(b=>b.dataset.destination===previous)?.focus();
  }
  input.addEventListener('input',render);
  $('to').addEventListener('change',()=>{ status.textContent=''; }); // a hand-picked place makes the confirmation stale
  input.addEventListener('keydown',e=>{
    if (e.key==='Escape') { e.preventDefault(); clear(true); }
    else if (e.key==='ArrowDown' || e.key==='ArrowUp') {
      const found=buttons();
      if (found.length) { e.preventDefault(); found[e.key==='ArrowDown'?0:found.length-1].focus(); }
    }
  });
  list.addEventListener('keydown',e=>{
    if (e.key==='Escape') { e.preventDefault(); clear(true); return; }
    const found=buttons(), i=found.indexOf(e.target);
    if (i<0) return;
    const next={ArrowDown:Math.min(i+1,found.length-1),ArrowUp:i-1,Home:0,End:found.length-1}[e.key];
    if (next===undefined) return;
    e.preventDefault();
    if (next<0) input.focus(); else found[next].focus();
  });
  return {refresh:render};
}
