/* Hablo look "Sunny Mediterranean" (v1.2.0): drawn icons, Sol the mascot,
   unit pictures, confetti and the Light/Dark/Automatic setting.
   Pure drawing helpers: nothing here reads or changes progress. */
(function () {
  'use strict';

  /* ---------- icons (stroke drawings, coloured by the text colour) ---------- */
  const P = {
    home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    review: '<path d="M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5"/>',
    chart: '<path d="M5 20V12M12 20V5M19 20v-9"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9L7 7M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
    play: '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    cross: '<path d="M6 6l12 12M18 6L6 18"/>',
    skip: '<path d="M5 5l9 7-9 7zM18 5v14"/>',
    speaker: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
    book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 21V5M8 7h7"/>',
    cards: '<rect x="3" y="6" width="14" height="14" rx="2"/><path d="M7 3h12a2 2 0 0 1 2 2v12"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
    bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z"/>',
    headphones: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="5" height="7" rx="2"/><rect x="16" y="14" width="5" height="7" rx="2"/>',
    pen: '<path d="M4 20l4-1 11-11-3-3L5 16zM14 6l3 3"/>',
    speech: '<path d="M4 5h16v11H9l-5 4z"/>',
    save: '<path d="M5 3h11l4 4v14H5zM8 3v6h8M8 21v-7h8v7"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
    sparkle: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6"/>',
    moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
    trophy: '<path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 14v4M8 21h8M9 18h6"/>',
    // filled ones
    flame: '<path d="M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-5 3-6 0 2 1 3 2 3 0-4-1-6 1-9z" fill="currentColor" stroke="none"/>',
    star: '<path d="M12 2l3 7 7 .6-5.3 4.6L18.4 21 12 17.3 5.6 21l1.7-6.8L2 9.6 9 9z" fill="currentColor" stroke="none"/>',
    snow: '<path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7M9 4l3 2 3-2M9 20l3-2 3 2"/>'
  };
  function icon(name, cls) {
    return `<svg class="ic${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;
  }

  /* ---------- Sol, the sun mascot (an original drawing) ---------- */
  function sol(mood, cls) {
    const face = mood === 'cheer'
      ? '<path d="M38 46q4-5 8 0M54 46q4-5 8 0" fill="none" stroke="#2b2118" stroke-width="3" stroke-linecap="round"/><path d="M40 56q10 12 20 0z" fill="#2b2118"/>'
      : mood === 'sleepy'
        ? '<path d="M37 47h8M55 47h8" stroke="#2b2118" stroke-width="3" stroke-linecap="round"/><path d="M45 60q5 3 10 0" fill="none" stroke="#2b2118" stroke-width="3" stroke-linecap="round"/>'
        : '<circle cx="41" cy="46" r="4" fill="#2b2118"/><circle cx="59" cy="46" r="4" fill="#2b2118"/><path d="M42 58q8 8 16 0" fill="none" stroke="#2b2118" stroke-width="3.5" stroke-linecap="round"/>';
    const arms = mood === 'cheer' ? '<path d="M18 40l-9-8M82 40l9-8" stroke="#2b2118" stroke-width="3" stroke-linecap="round"/>' : '';
    return `<svg class="sol${cls ? ' ' + cls : ''}" viewBox="0 0 100 100" aria-hidden="true">
      <g class="sol-rays" stroke="#f2b33d" stroke-width="7" stroke-linecap="round"><path d="M50 4v12M50 84v12M4 50h12M84 50h12M17 17l9 9M74 74l9 9M17 83l9-9M74 26l9-9"/></g>
      <circle cx="50" cy="50" r="28" fill="#f2b33d"/>${face}
      <circle cx="34" cy="56" r="4" fill="#f08a6c" opacity=".7"/><circle cx="66" cy="56" r="4" fill="#f08a6c" opacity=".7"/>${arms}</svg>`;
  }

  /* ---------- unit pictures, chosen from the words in the unit title ---------- */
  const SCENES = {
    fiesta: '<path d="M0 14 Q90 44 180 14 T354 14" fill="none" class="sk" stroke-width="1.5" opacity=".5"/><g><path class="a1" d="M14 18l10 22 10-18z"/><path class="a2" d="M44 26l10 20 10-16z"/><path class="a3" d="M74 30l10 20 10-18z"/><path class="a4" d="M106 30l10 20 10-20z"/><path class="a1" d="M138 26l10 20 10-22z"/><path class="a2" d="M196 24l10 20 10-22z"/><path class="a3" d="M228 28l10 20 10-20z"/><path class="a4" d="M260 28l10 20 10-18z"/><path class="a1" d="M292 24l10 20 10-16z"/><path class="a2" d="M324 18l10 20 10-12z"/></g><g class="wall"><rect x="40" y="70" width="44" height="40" rx="3"/><rect x="230" y="64" width="54" height="46" rx="3"/><path d="M118 110V72q22-22 44 0v38z"/></g><g class="a2"><rect x="52" y="80" width="10" height="14" rx="5"/><rect x="66" y="80" width="10" height="14" rx="5"/><rect x="132" y="84" width="16" height="26" rx="8"/><rect x="246" y="76" width="10" height="14" rx="5"/><rect x="262" y="76" width="10" height="14" rx="5"/></g>',
    celebrate: '<g class="a3"><circle cx="60" cy="30" r="3"/><circle cx="300" cy="26" r="3"/><circle cx="250" cy="44" r="2"/></g><rect class="a1" x="132" y="62" width="90" height="48" rx="6"/><rect class="a3" x="144" y="42" width="66" height="22" rx="5"/><path class="sk" d="M158 42V28M177 42V24M196 42V28" stroke-width="3" stroke-linecap="round"/><path class="a3" d="M158 22q-3 4 0 6 3-2 0-6zM177 18q-3 4 0 6 3-2 0-6zM196 22q-3 4 0 6 3-2 0-6z"/><path d="M132 84q11 8 22 0t23 0 22 0 23 0" fill="none" class="s3" stroke-width="3"/><rect class="a2" x="60" y="78" width="34" height="32" rx="4"/><path class="s3" d="M60 92h34M77 78v32" stroke-width="4"/><rect class="a4" x="258" y="80" width="30" height="30" rx="4"/><path class="s1" d="M258 95h30M273 80v30" stroke-width="4"/>',
    music: '<g transform="translate(150 20) rotate(28)"><ellipse class="a1" cx="30" cy="70" rx="26" ry="22"/><ellipse class="a1" cx="30" cy="40" rx="20" ry="17"/><circle class="ink" cx="30" cy="56" r="7"/><rect class="ink" x="26" y="-30" width="8" height="64" rx="2"/><rect class="ink" x="23" y="-38" width="14" height="12" rx="3"/></g><g class="a2"><path d="M60 40v34a7 7 0 1 1-4-6V36l22-6v30a7 7 0 1 1-4-6V35z"/></g><g class="a3"><path d="M280 34v30a7 7 0 1 1-4-6V34z"/></g>',
    history: '<path class="wall" d="M120 110V52h18v-10h12v10h12V38h22v14h12v-10h12v10h18v58z"/><path class="a1" d="M166 110V88a11 11 0 0 1 22 0v22z"/><rect class="a2" x="132" y="64" width="10" height="14" rx="5"/><rect class="a2" x="212" y="64" width="10" height="14" rx="5"/><path class="sk" d="M174 38V16" stroke-width="2.5"/><path class="a1" d="M174 16h22l-5 6 5 6h-22z"/><g class="wall" opacity=".85"><rect x="40" y="62" width="10" height="48"/><rect x="62" y="62" width="10" height="48"/><rect x="84" y="62" width="10" height="48"/><path d="M34 62h66l-6-10H40z"/><rect x="262" y="62" width="10" height="48"/><rect x="284" y="62" width="10" height="48"/><path d="M256 62h44l-6-10h-32z"/></g>',
    paris: '<g fill="none" class="sk" stroke-width="2.5" stroke-linejoin="round"><path d="M84 110L104 18l20 92M92 78h24M98 50h12M104 18V8"/><path d="M180 110V82h56v28M176 82h64M190 82V70q18-26 36 0v12M208 46v-8M196 110V92M208 110V92M220 110V92"/></g><g class="wall"><rect x="20" y="86" width="44" height="24"/><rect x="262" y="80" width="30" height="30"/><rect x="296" y="90" width="40" height="20"/></g><g class="a2"><rect x="28" y="92" width="6" height="8"/><rect x="40" y="92" width="6" height="8"/><rect x="52" y="92" width="6" height="8"/><rect x="270" y="88" width="6" height="8"/></g>',
    city: '<g class="wall"><rect x="30" y="54" width="44" height="56" rx="2"/><rect x="84" y="34" width="36" height="76" rx="2"/><rect x="130" y="62" width="50" height="48" rx="2"/><rect x="214" y="40" width="40" height="70" rx="2"/><rect x="264" y="60" width="54" height="50" rx="2"/></g><g class="a2"><rect x="40" y="64" width="8" height="10"/><rect x="56" y="64" width="8" height="10"/><rect x="40" y="82" width="8" height="10"/><rect x="56" y="82" width="8" height="10"/><rect x="94" y="44" width="6" height="10"/><rect x="106" y="44" width="6" height="10"/><rect x="94" y="62" width="6" height="10"/><rect x="106" y="62" width="6" height="10"/><rect x="224" y="50" width="8" height="10"/><rect x="238" y="50" width="8" height="10"/><rect x="224" y="68" width="8" height="10"/><rect x="238" y="68" width="8" height="10"/></g><g class="a1"><rect x="140" y="72" width="12" height="38" rx="6"/><rect x="276" y="72" width="10" height="14" rx="5"/><rect x="294" y="72" width="10" height="14" rx="5"/></g><circle class="a4" cx="196" cy="84" r="14"/><rect class="ink" x="194" y="94" width="4" height="16"/>',
    country: '<path class="a4" d="M0 110q60-50 120-20t120-14 114 6v28z" opacity=".8"/><g class="a4"><circle cx="60" cy="78" r="12"/><circle cx="290" cy="74" r="10"/></g><rect class="ink" x="58" y="86" width="4" height="16"/><rect class="ink" x="288" y="82" width="4" height="14"/><path class="wall" d="M150 104V80l22-16 22 16v24z"/><path class="a1" d="M146 82l26-20 26 20-4 2-22-16-22 16z"/><rect class="a2" x="166" y="88" width="12" height="16" rx="2"/><path class="sk" d="M210 104h70M216 98h58" stroke-width="1.5" opacity=".4"/>',
    landscape: '<path class="a4" d="M0 110L70 50l50 40 60-60 80 80 40-30 54 30z" opacity=".85"/><path class="wall" d="M160 50l20-20 20 20-8-4-12 6-10-6z"/><path class="a2" d="M0 110q90-12 180 0t174 0v8H0z"/>',
    sport: '<circle class="wall" cx="177" cy="70" r="30"/><path class="sk" d="M177 40v60M147 70h60M156 49q21 21 0 42M198 49q-21 21 0 42" fill="none" stroke-width="2.5"/><path class="s2" d="M40 110V60h50v50M40 60l50 50M90 60l-50 50" fill="none" stroke-width="2.5" opacity=".7"/><rect class="a1" x="276" y="56" width="6" height="54"/><path class="a3" d="M282 56l26 9-26 9z"/>',
    books: '<g transform="translate(110 40)"><rect class="a1" x="0" y="10" width="22" height="60" rx="2"/><rect class="a2" x="26" y="0" width="22" height="70" rx="2"/><rect class="a3" x="52" y="16" width="18" height="54" rx="2"/><rect class="a4" x="76" y="6" width="22" height="64" rx="2" transform="rotate(8 87 38)"/><path class="s3" d="M4 22h14M30 14h14M30 56h14" stroke-width="3"/></g><g transform="translate(240 48)"><rect class="ink" width="70" height="46" rx="4" opacity=".85"/><path class="a3" d="M28 13v20l17-10z"/><g class="wall"><rect x="4" y="4" width="6" height="5"/><rect x="4" y="37" width="6" height="5"/><rect x="60" y="4" width="6" height="5"/><rect x="60" y="37" width="6" height="5"/></g></g>',
    art: '<path class="wall" d="M120 70c0-26 24-40 56-40s58 16 58 38c0 14-14 16-24 14-12-2-16 8-10 18 6 12-10 18-26 18-30 0-54-20-54-48z"/><circle class="a1" cx="150" cy="62" r="8"/><circle class="a2" cx="176" cy="48" r="8"/><circle class="a3" cx="204" cy="58" r="8"/><circle class="a4" cx="150" cy="90" r="8"/><path class="sk" d="M250 30l-40 54" stroke-width="5" stroke-linecap="round"/><path class="a1" d="M206 80l8 8-12 6z"/><rect class="wall" x="40" y="44" width="50" height="40" rx="2"/><path class="a2" d="M46 78l14-18 10 12 6-6 10 12z"/><circle class="a3" cx="78" cy="54" r="5"/>',
    work: '<rect class="a1" x="140" y="52" width="76" height="52" rx="6"/><path class="sk" d="M164 52v-8a4 4 0 0 1 4-4h20a4 4 0 0 1 4 4v8" fill="none" stroke-width="4"/><path class="s3" d="M140 74h76" stroke-width="4"/><rect class="a3" x="172" y="68" width="12" height="12" rx="2"/><g class="wall"><rect x="40" y="60" width="60" height="40" rx="4"/><rect x="256" y="40" width="54" height="64" rx="3"/></g><path class="s2" d="M50 74h40M50 84h28M266 54h34M266 64h34M266 74h22" stroke-width="3" stroke-linecap="round"/>',
    family: '<path class="wall" d="M130 110V70l46-34 46 34v40z"/><path class="a1" d="M122 72l54-42 54 42-6 4-48-38-48 38z"/><rect class="a2" x="166" y="82" width="20" height="28" rx="3"/><path class="a1" d="M176 62c-4-6-14-4-12 4 1 4 12 10 12 10s11-6 12-10c2-8-8-10-12-4z"/><g class="a2"><circle cx="60" cy="66" r="8"/><path d="M48 110V86q12-12 24 0v24z"/></g><g class="a3"><circle cx="86" cy="76" r="6"/><path d="M77 110V92q9-9 18 0v18z"/></g><g class="a4"><circle cx="290" cy="66" r="8"/><path d="M278 110V86q12-12 24 0v24z"/></g>',
    tech: '<rect class="ink" x="150" y="30" width="54" height="84" rx="8" opacity=".9"/><rect class="wall" x="156" y="40" width="42" height="62" rx="3"/><g class="a2"><rect x="162" y="48" width="14" height="14" rx="3"/><rect x="180" y="48" width="12" height="14" rx="3"/></g><g class="a1"><rect x="162" y="68" width="14" height="14" rx="3"/></g><g class="a3"><rect x="180" y="68" width="12" height="14" rx="3"/></g><path class="s2" d="M60 70q20-24 40 0M70 80q10-12 20 0" fill="none" stroke-width="4" stroke-linecap="round"/><circle class="a2" cx="80" cy="90" r="4"/><rect class="a1" x="250" y="62" width="60" height="40" rx="4"/><path class="s3" d="M250 70l30 18 30-18" fill="none" stroke-width="3"/>',
    leisure: '<path class="a1" d="M110 60q50-40 100 0z"/><path class="sk" d="M160 40v66" stroke-width="3"/><path class="a2" d="M90 100l40-24h60l20 24z" opacity=".9"/><rect class="wall" x="240" y="74" width="32" height="30" rx="4"/><path class="sk" d="M272 82h6a6 6 0 0 1 0 12h-6" fill="none" stroke-width="3"/><path class="s1" d="M250 66q4-6 0-12M262 66q4-6 0-12" fill="none" stroke-width="2.5" stroke-linecap="round"/><g class="a3"><circle cx="60" cy="88" r="10"/></g>',
    support: '<path class="a1" d="M177 96c-30-18-46-34-46-50 0-14 18-22 30-10l16 14 16-14c12-12 30-4 30 10 0 16-16 32-46 50z"/><path class="wall" d="M90 110q20-30 60-20l30 10-30 6M264 110q-20-30-60-20l-30 10 30 6" opacity=".95"/><g class="a3"><circle cx="70" cy="40" r="4"/><circle cx="290" cy="40" r="4"/></g>',
    legend: '<path class="a4" d="M110 92q20-40 60-34 20-26 50-10 30 0 34 30-30-6-44 10-24-14-44 4-30-10-56 0z"/><circle class="ink" cx="236" cy="62" r="3"/><path class="a1" d="M170 58l-6-16 12 10zM196 50l2-16 8 14z"/><path class="a3" d="M256 74q16-4 30 4-14 0-30 4z"/><g class="a3"><path d="M60 34l3 7 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z"/><path d="M300 30l2 5 5 1-4 3 1 5-4-2-4 2 1-5-4-3 5-1z"/></g>',
    world: '<circle class="a2" cx="177" cy="66" r="40"/><path class="a4" d="M150 46q12-6 20 2t-2 16-16 10-8-14zM186 34q16 2 24 16-10 6-18 0t-6-16zM190 76q12-4 18 6-6 14-18 12z"/><path class="sk" d="M137 66h80M177 26v80" fill="none" stroke-width="1.2" opacity=".35"/><path class="a1" d="M70 104V56l20 10-20 10" /><rect class="ink" x="68" y="54" width="3" height="56"/>',
    generic: '<g class="wall"><rect x="60" y="74" width="40" height="36" rx="3"/><rect x="250" y="70" width="48" height="40" rx="3"/></g><g class="a2"><rect x="72" y="84" width="10" height="14" rx="5"/><rect x="262" y="80" width="10" height="14" rx="5"/><rect x="278" y="80" width="10" height="14" rx="5"/></g><path class="a2" d="M0 104q90-14 180 0t174 0v14H0z" opacity=".8"/>'
  };
  const RULES = [
    ['paris', /paris/], ['music', /music|musique|baile|danse|dance|cancion|chanson/],
    ['celebrate', /celebra|cumplea|boda|navidad|noel|wedding|birthday|religi|tradition/],
    ['fiesta', /fiesta|festiv|fete|carnaval|carnival|saison|season/],
    ['legend', /leyenda|legend|dicho|saying|\bconte|myth/], ['family', /famil|portrait/],
    ['history', /histor|pasado|passe|huella|trace|epoque|siglo|siecle|memoir|souvenir/], ['tech', /tecnolog|technolog|consum|internet|numerique|digital/],
    ['support', /apoyo|support|solidar|social|crainte|fear|salud|sante|health/], ['work', /trabaj|empleo|laboral|job|work|metier|travail|entrevista|interview|vocacion|educacion|education|formation|jubila|retire|desempleo/],
    ['sport', /deport|sport/], ['books', /literat|libro|livre|cine|film|cinema|lectur|reading/], ['art', /arte|\bart|museo|musee|peint|pintur/],
    ['city', /urban|ciudad|ville|city|bruxelles|brussels|madrid|barcelona/], ['country', /rural|campo|campagne|village|pueblo|touraine|habiter|living/],
    ['world', /\bpais(es)?\b|\bpays\b|countr|mundo|monde|world|viaj|voyage|travel/], ['landscape', /paisaj|paysage|landscape|montan|mountain|region|natur/],
    ['leisure', /ocio|loisir|free time|tiempo libre|vacacion|holiday|temps libre|si j'avais/]
  ];
  const fold = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  function sceneFor(unit) {
    const t = fold((unit.title || '') + ' ' + (unit.titleEn || ''));
    for (const [k, re] of RULES) if (re.test(t)) return k;
    return 'generic';
  }
  function unitArt(unit) {
    const k = sceneFor(unit);
    return `<svg class="art" viewBox="0 0 354 118" preserveAspectRatio="xMidYMid slice" aria-hidden="true" data-scene="${k}">
      <rect class="sky" width="354" height="118"/>${k === 'fiesta' ? '' : '<circle class="a3" cx="316" cy="30" r="14"/>'}
      <path class="hill" d="M0 118V96q30-14 60-6t60 0 60-10 60 6 60-4 54 2v34z"/>${SCENES[k]}</svg>`;
  }

  /* ---------- confetti (CSS animation; skipped when the device asks for less motion) ---------- */
  function confetti(host, n = 46) {
    if (!host || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    const box = document.createElement('div'); box.className = 'confetti'; box.setAttribute('aria-hidden', 'true');
    const cols = ['var(--fire)', 'var(--brand)', 'var(--sun)', 'var(--leaf)'];
    let h = '';
    for (let i = 0; i < n; i++) {
      const l = Math.random() * 100, d = Math.random() * 0.8, dur = 1.8 + Math.random() * 1.6, r = Math.round(Math.random() * 360);
      const w = 6 + Math.round(Math.random() * 6), round = Math.random() < 0.3;
      h += `<i style="left:${l}%;width:${w}px;height:${round ? w : w * 1.8}px;background:${cols[i % 4]};border-radius:${round ? '50%' : '2px'};animation-delay:${d}s;animation-duration:${dur}s;--r:${r}deg"></i>`;
    }
    box.innerHTML = h; host.appendChild(box);
    setTimeout(() => box.remove(), 4200);
  }

  /* ---------- appearance: Automatic / Light / Dark, kept per device ---------- */
  const KEY = 'hablo-theme';
  const Theme = {
    get() { try { return localStorage.getItem(KEY) || 'auto'; } catch (e) { return 'auto'; } },
    set(v) { try { localStorage.setItem(KEY, v); } catch (e) { /* ignore */ } Theme.apply(); },
    isDark() {
      const v = Theme.get();
      return v === 'dark' || (v === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
    },
    apply() {
      const v = Theme.get(); const root = document.documentElement;
      if (v === 'auto') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', v);
      const m = document.querySelector('meta[name="theme-color"]');
      if (m) m.setAttribute('content', Theme.isDark() ? '#17120f' : '#fbf6ee');
    }
  };
  Theme.apply();
  if (window.matchMedia) { try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', Theme.apply); } catch (e) { /* old browser */ } }

  window.Look = { icon, sol, unitArt, sceneFor, confetti, Theme };
})();
