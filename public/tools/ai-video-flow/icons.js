const paths = {
  down: 'm6 9 6 6 6-6', up:'m6 15 6-6 6 6', right:'m9 6 6 6-6 6',
  plus:'M12 5v14M5 12h14', close:'M6 6l12 12M18 6 6 18', check:'m4 12 5 5L20 6',
  settings:'M3 7h4m4 0h10M3 17h10m4 0h4M7 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0m6 10a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  folder:'M3 18V6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 10h18',
  cloud:'M6 17a5 5 0 0 1-.7-9.8A7 7 0 0 1 18.6 9 4 4 0 0 1 19 17h-1M9 15l2 2 5-5',
  upload:'M5 17a4.6 4.6 0 0 1 .4-8.7A6.7 6.7 0 0 1 18.5 9a4.2 4.2 0 0 1 .5 8M12 21V11m-4 4 4-4 4 4',
  download:'M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4',
  doc:'M14 3H6Q4 3 4 5v14q0 2 2 2h12q2 0 2-2V9l-6-6Zm0 0v6h6M8 13h8M8 17h5',
  import:'M14 3H6Q4 3 4 5v14q0 2 2 2h12q2 0 2-2V9l-6-6Zm0 0v6h6M12 17v-6m-3 3 3-3 3 3',
  eye:'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Zm7 0a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  undo:'M9 5 4 10l5 5M4 10h10a6 6 0 0 1 6 6v2',
  redo:'m15 5 5 5-5 5m5-5H10a6 6 0 0 0-6 6v2',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2',
  text:'M4 7V4h16v3M12 4v16m-4 0h8',
  cut:'M4 5a3 3 0 1 0 6 0 3 3 0 1 0-6 0m0 14a3 3 0 1 0 6 0 3 3 0 1 0-6 0M9 7l11 13M9 17 20 4',
  movie:'M3 10h18v9q0 2-2 2H5q-2 0-2-2V10Zm0 0-1-4 18-4 1 4-18 4Zm3-5 4 3m2-4 4 3',
  camera:'M3 7q0-1 2-1h9q2 0 2 2v8q0 2-2 2H5q-2 0-2-2V7Zm13 3 5-3v10l-5-3',
  switch:'M3 8h17m-4-4 4 4-4 4m5 4H4m4-4-4 4 4 4',
  copy:'M9 10q0-2 2-2h8q2 0 2 2v9q0 2-2 2h-8q-2 0-2-2v-9ZM5 16q-2 0-2-2V5q0-2 2-2h8q2 0 2 2',
  edit:'M4 16 16 4a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L8 20l-5 1 1-5ZM14 6l4 4',
  music:'M10 17V5l10-2v12M10 17a3.5 3 0 1 1-7 0 3.5 3 0 0 1 7 0Zm10-2a3.5 3 0 1 1-7 0 3.5 3 0 0 1 7 0Z',
  mic:'M9 6a3 3 0 1 1 6 0v6a3 3 0 1 1-6 0V6Zm-4 5a7 7 0 1 0 14 0M12 18v3',
  image:'M3 5q0-2 2-2h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5Zm0 12 5-5 4 4 4-5 5 5M15 8a1 1 0 1 0 2 0 1 1 0 1 0-2 0',
  panel:'M3 6q0-2 2-2h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6Zm12-2v16',
  list:'M4 6h.1M4 12h.1M4 18h.1M9 6h11M9 12h11M9 18h11',
  more:'M5 12h.1m6.9 0h.1m6.9 0h.1',
  grip:'M9 5h.1m5.9 0h.1M9 12h.1m5.9 0h.1M9 19h.1m5.9 0h.1',
  trash:'M3 6h18M9 6V3h6v3M5 6l1 14q0 1 1 1h10q1 0 1-1l1-14M10 10v7m4-7v7',
  merge:'M5 3v3q0 4 4 6t4 6v3m6-18v3q0 4-4 6M9 17l4 4 4-4',
  collapse:'M5 3h14M5 21h14m-11-7 4-4 4 4',
  expand:'M5 3h14M5 21h14M8 10l4 4 4-4',
  play:'M7 4v16l13-8Z', search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  grid:'M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3Zm11 0h7v7h-7Z',
  layers:'m2 7 10-5 10 5-10 5L2 7Zm0 5 10 5 10-5M2 17l10 5 10-5',
  move:'M12 2v20M2 12h20M8 6l4-4 4 4M8 18l4 4 4-4M6 8l-4 4 4 4m12-8 4 4-4 4'
}

export function icon(name,size=17) {
  const stroke = name === 'more' || name === 'grip' ? 3.4 : 1.8
  return `<svg class="ico" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`
}

export const logo = `<svg class="wordmark" width="34" height="34" viewBox="0 0 36 36" fill="none" aria-hidden="true">
  <path d="M3 10A7 7 0 0 1 10 3H30L25 10H3Z" fill="#9d94ff"/>
  <path d="M3 14 7 8H29a4 4 0 0 1 4 4v2L12 30H6a3 3 0 0 1-3-3Z" fill="#7364ff"/>
  <path d="M3 19 7 13H33V26a7 7 0 0 1-7 7H9a6 6 0 0 1-6-6Z" fill="#5544eb"/>
  <path d="M14 17.3a1 1 0 0 1 1.5-.9l9 5.3a1 1 0 0 1 0 1.7l-9 5.2a1 1 0 0 1-1.5-.9Z" fill="white"/>
</svg>`
