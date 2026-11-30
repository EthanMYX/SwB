export const glyph = {
  S: { d: 'M663 -20Q476 -20 337 36.5Q198 93 120.5 207.5Q43 322 41 496L385 496Q390 425 424.5 376.5Q459 328 518.5 303Q578 278 658 278Q731 278 782.5 298Q834 318 862 353Q890 388 890 434Q890 476 864 505.5Q838 535 785.5 557.5Q733 580 651 598L494 634Q302 678 191 777.5Q80 877 80 1048Q80 1186 155 1290Q230 1394 361.5 1452Q493 1510 663 1510Q836 1510 964 1451.5Q1092 1393 1162 1287.5Q1232 1182 1234 1043L888 1043Q882 1123 824.5 1167.5Q767 1212 662 1212Q592 1212 545.5 1194Q499 1176 475.5 1144Q452 1112 452 1072Q452 1028 478 997Q504 966 553.5 945Q603 924 670 909L797 880Q907 856 992 816Q1077 776 1135.5 721Q1194 666 1224 594Q1254 522 1254 433Q1254 291 1183.5 189.5Q1113 88 981 34Q849 -20 663 -20Z', adv: 1295 },
  B: { d: 'M84 0L84 1490L705 1490Q872 1490 985 1442.5Q1098 1395 1155 1310Q1212 1225 1212 1113Q1212 1028 1176.5 961.5Q1141 895 1078.5 851Q1016 807 934 790L934 774Q1024 771 1100.5 726.5Q1177 682 1223.5 603Q1270 524 1270 417Q1270 297 1209.5 202.5Q1149 108 1033.5 54Q918 0 753 0ZM443 290L667 290Q783 290 839 335Q895 380 895 458Q895 516 868 558Q841 600 791.5 623Q742 646 674 646L443 646ZM443 877L643 877Q702 877 747.5 897Q793 917 819 953.5Q845 990 845 1043Q845 1117 792 1160.5Q739 1204 649 1204L443 1204Z', adv: 1303 },
};

export const UNITS = 2048;
export const W_OUTLINE = [[293, 0], [1, 1118], [359, 1118], [510, 401], [518, 401], [681, 1118], [1028, 1118], [1195, 406], [1204, 406], [1350, 1118], [1708, 1118], [1416, 0], [1035, 0], [861, 652], [848, 652], [674, 0]];
export const W_JOIN = 1349;
export const W_STEP = 1658;
export const W_TAIL = 49;
export const W_CENTER = 854.5;

export function wRow(centers: number[], scaleX: number, unit: number, baseline: number) {
  const f = (n: number) => n.toFixed(2);
  return centers.map((c) => 'M' + W_OUTLINE.map(([x, y]) => f(c + (x - W_CENTER) * scaleX * unit) + ' ' + f(baseline - y * unit)).join('L') + 'Z').join('');
}
export const X_HEIGHT = 1118;
export const BRAND_TRACK = -51, BRAND_W_X = glyph.S.adv + BRAND_TRACK, BRAND_B_X = BRAND_W_X + 1709 + BRAND_TRACK, BRAND_EXTRA = 2 * W_JOIN;
export const BRAND_REACH = (BRAND_B_X + BRAND_EXTRA + Math.max(...[...glyph.B.d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => Number(m[1])))) / UNITS;

export class Spring {
  x: number; v = 0; t: number; k = 0; z = 0;
  constructor(x: number, period = .5, zeta = .6) { this.x = x; this.t = x; this.tune(period, zeta); }
  tune(period: number, zeta: number) { this.k = 2 * Math.PI / period; this.z = zeta; return this; }
  step(dt: number) {
    const n = Math.max(1, Math.ceil(dt / .004)), h = dt / n;
    for (let i = 0; i < n; i++) { this.v += (-this.k * this.k * (this.x - this.t) - 2 * this.z * this.k * this.v) * h; this.x += this.v * h; }
  }
  snap(x = this.t) { this.x = this.t = x; this.v = 0; }
  get settled() { return Math.abs(this.x - this.t) < 1e-3 && Math.abs(this.v) < 1e-3; }
}

export const slowFactor = () => Math.max(1, Number(new URLSearchParams(location.search).get('slow')) || 1);
