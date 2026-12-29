(function cabinCarArtwork() {
  'use strict';

  // The full illustration is local to its SVG. Multiple cars can coexist, even in a hidden preview.
  let instance = 0;
  const position = ['主驾', '副驾', '左后座', '右后座'];

  function gradient(id, colors, axis = 'x') {
    const [x, y] = axis === 'x' ? [100, 0] : axis === 'y' ? [0, 100] : [90, 85];
    const stops = colors.split(' ');
    return `<linearGradient id="${id}" x1="0%" y1="0%" x2="${x}%" y2="${y}%">${stops.map((c, i) => {
      const [color, offset] = c.split(':');
      return `<stop offset="${offset ?? i * 100 / (stops.length - 1)}%" stop-color="#${color}"/>`;
    }).join('')}</linearGradient>`;
  }

  function carMarkup(code, interactive) {
    const ref = key => `url(#${code}-${key})`;
    const grad = (key, stops, axis) => gradient(`${code}-${key}`, stops, axis);
    const mirror = content => content + `<g transform="scale(-1 1)">${content}</g>`;
    const body = `M0 9 C-35 9 -78 12 -94 26 Q-105 34 -110 53
      C-118 84 -115 132 -115 153 Q-114 175 -113 185
      L-113 321 C-113 352 -119 367 -118 407 Q-118 460 -107 493
      Q-103 511 -90 519 C-76 526 -38 529 0 529
      C38 529 76 526 90 519 Q103 511 107 493
      Q118 460 118 407 C119 367 113 352 113 321
      L113 185 Q114 175 115 153 C115 132 118 84 110 53
      Q105 34 94 26 C78 12 35 9 0 9Z`;
    const seats = (x, y, i) => {
      const side = x < 0 ? -1 : 1;
      return `<g data-seat="${i}" transform="translate(${x} ${y}) scale(${side} ${i < 2 ? 1 : .95})"
        ${interactive ? `tabindex="0" role="button" aria-label="${position[i]}" aria-pressed="false"` : ''}>
        <rect x="-38" y="-50" width="79" height="101" rx="10" fill="transparent" pointer-events="all"/>
        <rect x="-32" y="-40" width="66" height="84" rx="15" fill="#00050b" opacity=".74"/>
        <rect x="-34" y="-44" width="68" height="88" rx="16" fill="none" class="cc-selection" stroke="#6ef9df" stroke-width="3.5"/>
        <rect x="-35" y="-45" width="70" height="90" rx="17" fill="none" class="cc-key" stroke="#f4ffff" stroke-width="3" stroke-dasharray="5 5"/>
        <path d="M-29 -26 Q-30 -40 -18 -40 H18 Q30 -40 29 -26 L30 17
          Q29 36 18 37 H-18 Q-29 36 -30 17Z" fill="${ref('leather')}" stroke="#687483" stroke-width="1"/>
        <path d="M-21 -32 Q-17 -37 -13 -37 H13 Q17 -37 21 -32
          L20 -12 Q17 -7 18 0 L21 23 H-21 L-18 0 Q-17 -7 -20 -12Z"
          fill="${ref('pad')}" stroke="#161e29" stroke-width="1.6"/>
        <g stroke="#aabdcc" stroke-opacity=".15" stroke-width="1.5" fill="none">
          <path d="M-18 -28 Q0 -32 18 -28 M-18 -20 Q0 -24 18 -20 M-17 -12 Q0 -16 17 -12
            M-16 -4 Q0 -8 16 -4 M-16 4 Q0 0 16 4"/>
        </g>
        <g class="cc-person">
          <rect class="cc-insert" x="-25" y="-36" rx="11" width="50" height="66" fill="${ref('occupied')}"/>
          <path d="M-15 -32 H15 M-14 -27 H14" fill="none" stroke="#d5ffff" opacity=".3" stroke-width="1.4"/>
          <g class="cc-person-symbol" fill="#e9f8ff">
            <circle cx="0" cy="-16" r="6.6"/>
            <path d="M-12 3 Q-12 -7 0 -7 Q12 -7 12 3 Q12 6 0 6 Q-12 6 -12 3Z"/>
          </g>
        </g>
        <g class="cc-available" fill="none" stroke="#efffff" stroke-width="2.8" stroke-linecap="round" opacity=".45">
          <path d="M-7 -10 H7 M0 -17 V-3"/>
        </g>
        <path d="M-29 3 C-21 15 -15 15 0 14 Q22 14 29 3 L31 22
          C30 35 22 37 0 37 C-22 37 -30 35 -31 22Z" fill="${ref('back')}" stroke="#1a2530" stroke-width="1.3"/>
        <path d="M-28 8 Q-22 18 0 17 Q22 18 28 8" stroke="#9fb1be" opacity=".56" fill="none" stroke-width="1.5"/>
        <rect x="-16" y="21" width="32" height="16" rx="6" fill="#111924" stroke="#161c27" stroke-width="3"/>
        <rect x="-15.5" y="19" width="31" height="16" rx="5.5" fill="${ref('headrest')}" stroke="#748492" stroke-opacity=".63"/>
        <path d="M-11 23 H11" stroke="#bccbd7" stroke-opacity=".42" stroke-linecap="round" stroke-width="1.3"/>
        <g class="cc-locked">
          <path d="M-29 11 L30 -23" stroke="#0f212b" stroke-width="6" stroke-linecap="round"/>
          <path d="M-29 10 L30 -24" stroke="#99ffe6" stroke-width="3.7" stroke-linecap="round"/>
          <path d="M-30 14 l-3 -6 7 -4 3 6Z" fill="#253844" stroke="#b3ffef" stroke-width="1.5"/>
        </g>
        <g class="cc-loose" transform="translate(23 -26)">
          <circle r="10" fill="#ffb453" stroke="#523e2e" stroke-width="2"/>
          <path d="M0 -5 V1 M0 5 v.1" stroke="#452714" stroke-width="3.3" stroke-linecap="round"/>
        </g>
      </g>`;
    };

    const doors = (i, right) => {
      const front = i < 2, pivot = front ? 179 : 292;
      return `<g transform="scale(${right ? -1 : 1} 1) translate(-110 ${pivot})">
        <g data-door="${i}" class="cc-door">
          <g class="cc-door-open" opacity="0">
            <path d="M5 2 L-2 4 L-5 103 L10 107 L17 93 L18 23Z" fill="#111a25" stroke="#3a4953" stroke-width="1.5"/>
            <path d="M12 17 V86" fill="none" stroke="#5c737e" stroke-width="3"/>
            <path d="M5 27 L5 83" stroke="#7896a1" stroke-width="2"/>
          </g>
          <path d="M-3 3 Q-5 11 -4 42 L-4 105 Q-2 110 1 110 H10 Q14 105 13 97 L13 5Z"
            fill="${ref('edge')}" stroke="#35414c" stroke-width="1"/>
          <path d="M-1 7 L-1 101" fill="none" stroke="#fafcff" stroke-opacity=".72"/>
          <path d="M1 7 L1 104" stroke="#8795a7" opacity=".6"/>
          <rect x="-4.5" y="73" width="4.8" height="21" rx="2" fill="#334452"/>
          <path d="M-2.5 75 v15" stroke="#cad6df" stroke-width="1.8" stroke-linecap="round"/>
          <g class="cc-door-open" opacity="0">
            <path d="M13 14 Q6 48 14 90" stroke="#9baeba" fill="none" stroke-width="3"/>
            <path d="M1 104 L10 104" stroke="#ffae58" stroke-width="4" stroke-linecap="round"/>
          </g>
          ${front ? `<path d="M6 13 Q-7 11 -15 19 L-12 28 L6 26Z" fill="#1a2a36" stroke="#263744"/>
            <path d="M-6 17 Q-13 16 -26 22 L-30 29 Q-31 33 -27 37 Q-9 35 -6 29Z" fill="#101c27" stroke="#142330"/>
            <path d="M-6 17 Q-19 15 -29 24 L-30 30 Q-19 25 -7 26Z" fill="${ref('mirror')}" stroke="#aebdcc"/>
            <path d="M-29 30 Q-18 25 -12 26" fill="none" stroke="#f2ffff" stroke-width="1.4"/>` : ''}
        </g></g>`;
    };
    return `<svg xmlns="http://www.w3.org/2000/svg" id="${code}" viewBox="-214 -2 428 545"
      preserveAspectRatio="xMidYMid meet" width="100%" height="100%" style="display:block;overflow:visible;max-width:100%;max-height:100%"
      role="${interactive ? 'group' : 'img'}" aria-label="车辆俯视图">
      <defs>
        ${grad('paint', '273642:0 8a9aaa:1.8 e9f0f4:4.7 fff:7 bbc9d3:12 8b9dac:18 d6dfe6:27 f3f7f9:53 c6d1da:75 8191a0:84 c4ced8:89 f8fcff:95 93a0ac:98 334151:100')}
        ${grad('hood', '8d9eae:0 bccad6:8 e2ebf1:25 f3f7f9:50 cbd5de:76 a8b6c3:93 748593:100', 'diag')}
        ${grad('glass', '718b9d:0 304555:12 152432:42 0c131d:82 293a48:100','y')}
        ${grad('reflect', '75909f 3c515e 202c39 0c1623', 'diag')}
        ${grad('front', '182330 637684 e7f4ff b5c8db 647b90 203342', 'y')}
        ${grad('lamp', '6d94a7 b3edf7 f1ffff ecffff d3f6ff', 'x')}
        ${grad('mirror', '5f7583 c1ced9 f3f7fb 879aac', 'y')}
        ${grad('rubber', '0e1519 27313a 0b1117')}
        ${grad('edge', '2c3743:0 8e9ba8:18 e9f2fa:40 ffffff:57 b0c1cc:78 475766:100')}
        ${grad('dashboard', '263342 0f171e 3b4956 0a111c', 'y')}
        ${grad('leather', '111924 4a5969 202935 252f3d 465767 0c161e')}
        ${grad('back', '556570 26323f 1c2531 34434f 617181')}
        ${grad('headrest', '435564 596774 24303b 0f1820','y')}
        ${grad('pad', '28313c 3f4b59 1f2b38','y')}
        ${grad('occupied', '416a79 274a5b 1c3241','y')}
        ${grad('active', '5af1d3 1cb39b 14716f','diag')}
        ${grad('led', '351522 ad172d ff4151 ffc2b1 ff4c54 7e1020 3c1318','y')}
        <filter id="${code}-shadow" x="-30%" y="-30%" width="160%" height="160%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="8"/></filter>
        <filter id="${code}-light" x="-45%" y="-150%" width="190%" height="400%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="4.5"/></filter>
      </defs>
      <style>
        #${code} .cc-selection, #${code} .cc-person, #${code} .cc-loose, #${code} .cc-locked, #${code} .cc-key {opacity:0}
        #${code} [data-used] .cc-person, #${code} [data-used][data-belt] .cc-locked, #${code} [data-used]:not([data-belt]) .cc-loose {opacity:1}
        #${code} [data-used] .cc-available {opacity:0}
        #${code} [data-selected] .cc-insert {fill:${ref('active')}}
        #${code} [data-selected] .cc-person-symbol {fill:#103833}
        #${code} [data-selected] .cc-selection {opacity:1}
        #${code} [data-selected]:not([data-used]) .cc-available {stroke:#6ef9df;opacity:1}
        #${code} .cc-door {transform-origin:0 0;transform-box:view-box}
        #${code} .cc-door-open {transition:opacity .12s}
        #${code} .cc-door[data-open] .cc-door-open {opacity:1}
        #${code} .cc-door[data-open] {transform:rotate(58deg)}
        #${code} .cc-powered {opacity:0}
        #${code}[data-on] .cc-powered {opacity:1}
        #${code}:not([data-driving]) .cc-headlight-glow {opacity:.4}
        #${code} [role=button] {cursor:pointer;outline:none;touch-action:manipulation}
        #${code} [role=button]:focus-visible .cc-key {opacity:1}
        @media (hover:hover){#${code} [role=button]:hover:not([data-selected]) .cc-selection {opacity:.45}}
        @media (prefers-reduced-motion:no-preference) {
          #${code} .cc-door {transition:transform .32s cubic-bezier(.2,.7,.2,1)}
          #${code} .cc-selection, #${code} .cc-powered {transition:opacity .2s}
        }
      </style>
      <g transform="translate(0 5)" opacity=".63" filter="${ref('shadow')}"><path d="${body}" fill="#010409"/></g>
      ${mirror(`
        <g fill="${ref('rubber')}" stroke="#05090e" stroke-width="2">
          <rect x="-120" y="79" width="33" height="81" rx="11"/>
          <rect x="-122" y="379" width="33" height="82" rx="11"/>
        </g>
        <path d="M-118 90 V146 M-120 393 V444" stroke="#414956" stroke-width="1.7"/>
        <path d="M-117 102 V136 M-119 403 V435" stroke="#14202c" stroke-width="2"/>`)}
      <path d="${body}" fill="${ref('paint')}" stroke="#536273" stroke-width="2"/>
      <path d="M-93 30 Q-71 18 0 16 Q71 18 93 30 L87 34 Q0 20 -87 34Z" fill="#3c4a59"/>
      <path d="M-88 29 Q0 12 88 29" stroke="#ebf5f9" opacity=".85" fill="none" stroke-width="1.6"/>
      <path d="M-102 45 Q-59 23 0 25 Q59 23 102 45 L86 140 C54 110 -54 110 -86 140Z" fill="${ref('hood')}" stroke="#687b8d" stroke-width="1.6"/>
      ${mirror(`
        <path d="M-102 43 Q-96 87 -88 140 L-97 171 Q-111 136 -109 75Z" fill="#e8eef3" opacity=".7"/>
        <path d="M-95 49 Q-82 73 -74 127 Q-78 134 -86 139Z" fill="#718595" opacity=".43"/>
        <path d="M-94 45 Q-80 67 -73 126 L-67 123 Q-72 75 -94 45" fill="#f8fdff" opacity=".8"/>
        <path d="M-88 44 Q-74 52 -45 52 Q-64 57 -68 114 Q-76 62 -88 44" fill="#fff" opacity=".23"/>
        <path d="M-108 51 Q-91 22 -59 23 L-30 24 Q-73 29 -89 46 L-104 76Z" fill="#192732" stroke="#5a7485" stroke-width="1.6"/>
        <path d="M-105 53 Q-91 27 -57 25 Q-83 30 -94 49 L-101 61Z" fill="${ref('front')}"/>
        <path d="M-102 51 Q-90 32 -63 28" fill="none" stroke="#506a78" stroke-width="5" stroke-linecap="round"/>
        <g class="cc-powered">
          <path class="cc-headlight-glow" d="M-106 50 Q-94 25 -58 23" fill="none" stroke="#a3edff" stroke-opacity=".9" stroke-width="9" filter="${ref('light')}"/>
          <path d="M-104 51 Q-90 30 -61 26" fill="none" stroke="${ref('lamp')}" stroke-linecap="round" stroke-width="4.3"/>
          <path d="M-104 55 L-101 45" stroke="#ecffff" stroke-width="2.5"/>
        </g>
        <path d="M-110 68 Q-114 75 -113 122" stroke="#f1faff" stroke-width="1.5" fill="none"/>`)}
      <path d="M-46 27 Q0 20 46 27" stroke="#eeffff" stroke-width="1.5" opacity=".6" fill="none"/>
      <path d="M-8 37 L0 41 L8 37 L0 47Z" fill="#607182" stroke="#f6fafc" stroke-width="1.4"/>
      <path d="M-94 151 Q-90 128 -65 119 Q0 97 65 119 Q90 128 94 151
        L94 391 Q90 439 80 458 Q55 477 0 477 Q-55 477 -80 458 Q-90 439 -94 391Z"
        fill="#17232d" stroke="#5f7181" stroke-width="2.3"/>
      <path d="M-91 148 Q-86 124 -55 118 Q0 105 55 118 Q86 124 91 148 L80 201
        Q0 181 -80 201Z" fill="${ref('glass')}" stroke="#0c1621" stroke-width="3"/>
      <path d="M-87 150 Q-85 130 -58 122 Q-18 113 14 115 L-64 178 L-83 188Z" fill="#b7dcea" opacity=".09"/>
      <path d="M-84 141 Q-66 116 -5 115" stroke="#b9d7e7" opacity=".47" stroke-width="2.5" fill="none"/>
      <path d="M-3 115 H65 L-56 197 H-82Z" fill="#d3f0ff" opacity=".035"/>
      <path d="M-83 145 Q-64 167 0 164 Q64 167 83 145" stroke="#07111b" opacity=".66" fill="none" stroke-width="3"/>
      <path d="M-83 185 C-78 173 -40 160 0 165 C40 160 78 173 83 185 L84 396 L-84 396Z" fill="#101924"/>
      <path d="M-82 176 Q0 154 82 176 L84 197 Q0 184 -84 197Z" fill="${ref('dashboard')}"/>
      <path d="M-82 182 Q0 167 82 182" fill="none" stroke="#697988" stroke-width="2.5"/>
      <g class="cc-powered">
        <path d="M-81 182 Q0 167 81 182" fill="none" stroke="#5addd0" stroke-width="1.3"/>
        <path d="M-60 178 Q-46 170 -32 176" fill="none" stroke="#d4f8ff" stroke-width="3" stroke-linecap="round"/>
        <path d="M-55 181 H-42" fill="none" stroke="#51d9be" stroke-width="2" stroke-linecap="round"/>
      </g>
      <rect x="-10" y="184" width="20" height="116" rx="9" fill="${ref('dashboard')}" stroke="#44515c" stroke-width="1.6"/>
      <rect x="-7" y="220" width="14" height="20" rx="5" fill="#0f171f" stroke="#65717c"/>
      <circle cy="230" r="4.5" fill="${ref('edge')}"/>
      <rect x="-8" y="244" width="16" height="42" rx="6" fill="${ref('leather')}" stroke="#5b6871"/>
      <rect x="-19" y="174" width="38" height="23" rx="3" fill="#08111c" stroke="#637681" stroke-width="1.6"/>
      <g class="cc-powered">
        <rect x="-16" y="177" width="32" height="17" rx="1.5" fill="#244855"/>
        <path d="M-11 190 L-7 185 L-2 188 L5 182 L12 182" fill="none" stroke="#57e1d1" stroke-width="2"/>
      </g>
      <g transform="translate(-45 190)">
        <circle r="17" fill="#101720" fill-opacity=".58" stroke="#060c13" stroke-width="7"/>
        <circle r="17" fill="none" stroke="${ref('headrest')}" stroke-width="4.5"/>
        <path d="M-15 -3 H15 L12 1 L4 4 L1 16 H-1 L-4 4 L-12 1Z" fill="${ref('mirror')}"/>
        <circle r="7" fill="#222e3b" stroke="#748896" stroke-width="1.5"/>
      </g>
      <rect x="-81" y="320" width="162" height="79" rx="20" fill="#24313d" stroke="#465461"/>
      <rect x="-12" y="318" width="24" height="79" rx="8" fill="${ref('leather')}"/>
      <path d="M-83 401 Q0 407 83 401 L77 453 Q0 481 -77 453Z" fill="${ref('reflect')}" stroke="#0f1b28" stroke-width="3"/>
      <path d="M-78 408 H34 L-23 464 Q-50 463 -72 454Z" fill="#b3d8e2" opacity=".09"/>
      <path d="M-80 410 Q0 419 80 410 M-78 423 Q0 432 78 423 M-75 436 Q0 449 75 436 M-72 448 Q0 462 72 448"
        fill="none" stroke="#8ea1af" opacity=".17" stroke-width="1"/>
      <path d="M-92 460 Q0 487 92 460 L84 481 Q0 496 -84 481Z" fill="#354253" stroke="#a1aebd" stroke-width="1"/>
      <path d="M-90 459 Q0 482 90 459 L85 475 Q0 492 -85 475Z" fill="${ref('mirror')}" stroke="#d6e1eb" stroke-width="1.3"/>
      ${mirror(`
        <path d="M-112 157 Q-115 132 -97 112 L-91 138 L-85 178 L-85 396 L-87 434 Q-90 458 -100 477 Q-114 458 -112 391Z" fill="#22303e"/>
        <path d="M-107 158 L-95 138 L-90 195 L-90 282 L-107 282Z" fill="${ref('reflect')}"/>
        <path d="M-107 299 H-90 V398 L-108 375Z" fill="${ref('reflect')}"/>
        <path d="M-108 381 L-89 405 L-96 452 Q-109 433 -108 381" fill="${ref('glass')}"/>
        <path d="M-107 168 L-92 208 L-92 255 L-107 220Z M-107 312 L-92 343 L-92 370 L-107 340Z" fill="#c5e5fb" opacity=".12"/>
        <path d="M-108 287 L-83 285 V297 L-108 296Z" fill="#111920"/>
        <path d="M-88 169 Q-91 149 -96 137 L-98 115 L-99 99 Q-78 113 -76 173 L-78 191 L-79 398 Q-80 439 -92 467 L-100 476 Q-91 442 -89 408Z"
          fill="${ref('edge')}" stroke="#b2c1d0" stroke-width="1"/>
        <path d="M-88 162 V402 Q-90 436 -94 453" fill="none" stroke="#f1fbff" stroke-opacity=".85" stroke-width="1.6"/>
        <path d="M-112 420 Q-111 476 -94 492 Q-72 508 -36 505 Q-74 494 -82 478 L-96 461Z" fill="#8fa0b0" opacity=".65"/>
        <path d="M-104 457 L-92 484 Q-88 492 -68 497 L-19 502 Q-66 509 -91 499 Q-104 491 -105 476Z" fill="#3a161f" stroke="#594256" stroke-width="1.2"/>
        <path d="M-102 469 Q-98 497 -80 497 L-14 502 Q-80 503 -90 496 Q-103 485 -102 469" stroke="#c74450" fill="none" stroke-width="3.3"/>
        <path d="M-99 509 Q-74 519 -25 520" stroke="#d9e6ef" stroke-width="2.5" fill="none"/>`)}
      <path d="M-93 500 Q0 511 93 500 L76 513 Q0 524 -76 513Z" fill="${ref('hood')}" stroke="#7d8a98"/>
      <path d="M-89 517 Q0 529 89 517" fill="none" stroke="#222e39" stroke-width="4.2"/>
      <path d="M-95 493 Q-88 505 0 505 Q88 505 95 493" stroke="#431b2a" stroke-width="6" fill="none"/>
      <g class="cc-powered">
        <path d="M-101 476 Q-97 491 -90 495 Q-67 506 0 503 Q67 506 90 495 Q97 491 101 476"
          stroke="#ee2c40" stroke-width="8" stroke-opacity=".8" fill="none" filter="${ref('light')}"/>
        <path d="M-101 476 Q-97 491 -90 495 Q-67 506 0 503 Q67 506 90 495 Q97 491 101 476"
          stroke="${ref('led')}" stroke-width="4" fill="none"/>
        <path d="M-21 478 Q0 480 21 478" stroke="#ff4957" stroke-linecap="round" stroke-width="3" fill="none"/>
      </g>
      ${[0, 1, 2, 3].map(i => doors(i, i % 2 === 1)).join('')}
      ${seats(-45, 252, 0)}${seats(45, 252, 1)}${seats(-45, 355, 2)}${seats(45, 355, 3)}
    </svg>`;
  }

  class CabinCar {
    constructor(containerElement, onSeatClick) {
      this.container = containerElement;
      this.onSeatClick = typeof onSeatClick === 'function' ? onSeatClick : null;
      const code = `pa-cabin-car-${++instance}`;
      this.container.innerHTML = carMarkup(code, !!this.onSeatClick);
      this.svg = this.container.firstElementChild;
      this.seats = [...this.svg.querySelectorAll('g[data-seat]')];
      this.doors = [...this.svg.querySelectorAll('g[data-door]')];
      this.status = [];
      if (this.onSeatClick) {
        this.seats.forEach((node, index) => {
          node.addEventListener('click', () => this.onSeatClick(index));
          node.addEventListener('keydown', event => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            if (!event.repeat) this.onSeatClick(index);
          });
        });
      }
    }

    update(state, selectedSeatIndex = -1) {
      const on = state.power === 'on';
      const driving = on && state.gear === 'D';
      if (on !== this.on) {
        this.on = on;
        this.svg.toggleAttribute('data-on', on);
      }
      if (driving !== this.driving) {
        this.driving = driving;
        this.svg.toggleAttribute('data-driving', driving);
      }
      for (let i = 0; i < 4; i++) {
        const info = state.seats?.[i] || {};
        const person = info.person || '';
        const belt = !!info.belt;
        const door = !!info.door;
        const selected = selectedSeatIndex === i;
        const key = (person ? 1 : 0) | (belt ? 2 : 0) | (door ? 4 : 0) | (selected ? 8 : 0);
        if (this.status[i]?.key === key && this.status[i].person === person) continue;
        this.status[i] = { key, person };
        const node = this.seats[i];
        node.toggleAttribute('data-used', !!person);
        node.toggleAttribute('data-belt', belt);
        node.toggleAttribute('data-selected', selected);
        this.doors[i].toggleAttribute('data-open', door);
        if (this.onSeatClick) {
          node.setAttribute('aria-label', `${position[i]}，${person ? person + (belt ? '，已系安全带' : '，未系安全带') : '空位'}，车门${door ? '开启' : '关闭'}`);
          node.setAttribute('aria-pressed', String(selected));
        }
      }
    }
  }

  globalThis.CabinCar = CabinCar;
})();
