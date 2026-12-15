// Camera-shot references: when a frame's description says "close up", "medium shot", "high-angle"… a small line-art
// diagram of that shot is shown under the frame. Everything here is one simple figure drawn once and cropped (framing)
// plus a few side-view diagrams (angles). Experimental: delete this file, its <script> tag, the `shotRefs` call in
// app.js (frameCard) and the `.shots` rules at the end of canvas.css to remove the feature.

const SHOT_FIG = (() => {
  // left half of a standing figure, front view, 100 wide x 200 tall, centre line x = 50
  const half = `
    <path d="M37 29C36 12 50 9 50 9" /><path d="M37 29C38 36 39 42 43 46C46 48.5 50 49 50 49"/>
    <path d="M37 29C34.5 28 34 33 37.5 35"/>
    <path d="M41.5 27.5q3-2.2 6-.4"/><path d="M41.8 31.8q2.7-2.6 5.4 0q-2.7 2.4-5.4 0"/><circle cx="44.5" cy="31.8" r=".9"/><path d="M50 31.5v6.5l-2.2 1.6"/><path d="M46 43q4 2 8 0"/>
    <path d="M44.5 47v6.5"/>
    <path d="M44.5 53.5L31 57.5Q23 60 21.5 70L17 112"/><path d="M17 112l2.2 5.5l5.5-1.2l1-4"/><path d="M26 112.5L31.5 77"/>
    <path d="M31.5 77C33 92 32.5 106 32.5 118"/><path d="M32.5 118h17.5"/>
    <path d="M32.5 118L34 196"/><path d="M50 122L46 196"/><path d="M34 196l-9 4.5h21.5L46 196"/>
    <path d="M44.5 53.5Q50 57 50 57"/>`;
  return `<g class="fig">${half}<g transform="translate(100 0) scale(-1 1)">${half}</g></g>`;
})();

const SHOT_GROUND = `<path class="faint" d="M-300 200H400"/>`;
const shotSvg = (vb, inner, cls = "") => `<svg class="shot-svg ${cls}" viewBox="${vb}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const shotCrop = (vb) => shotSvg(vb, SHOT_FIG + SHOT_GROUND);

// a camera: body + lens, pointing right (angle in degrees, 0 = right, positive = down) with two dashed lines to the target
function shotCamera(cx, cy, tx, ty, top = [150, 42], bottom = [150, 137]) {
  const ang = (Math.atan2(ty - cy, tx - cx) * 180) / Math.PI;
  return `<g transform="translate(${cx} ${cy}) rotate(${ang.toFixed(1)})"><rect x="-13" y="-8" width="20" height="16" rx="1"/><path d="M7-5L15-9V9L7 5"/></g>
    <path class="faint dash" d="M${cx} ${cy}L${top[0]} ${top[1]}M${cx} ${cy}L${bottom[0]} ${bottom[1]}"/>`;
}
// a standing person seen from the side, tiny: head, body, arm, legs
const SHOT_SIDE = `<circle cx="150" cy="52" r="9"/><path d="M150 61V102M150 70L141 92M150 102L142 136M150 102L158 136"/><path class="faint" d="M10 137H190"/>`;
const shotAngle = (cx, cy, fig = SHOT_SIDE) => shotSvg("0 0 200 150", fig + shotCamera(cx, cy, 150, 78));

// a landscape with a tiny figure
const shotFar = shotSvg("0 0 200 150", `<path class="faint" d="M0 104H200"/><path d="M0 104L30 70L52 92L84 52L118 104"/><path d="M176 104L190 86L200 96"/><g transform="translate(142 80.5) scale(.12)">${SHOT_FIG}</g>`);

// over the shoulder: the back of a head and shoulder in front, a face further away
const shotOts = shotSvg("0 0 200 150", `<path d="M8 150C10 124 26 112 52 108C78 112 94 124 96 150"/><ellipse cx="52" cy="76" rx="26" ry="33"/><path d="M30 66C34 48 70 46 74 66"/>
  <ellipse cx="146" cy="58" rx="17" ry="22"/><path d="M129 52C132 38 160 36 163 52"/><path d="M137 56q4-2 8 0M151 56q4-2 8 0M148 59v9l-3 2M142 77q6 3 12 0"/><path d="M122 150C124 118 140 106 150 104C164 106 180 118 182 150"/>`);

// a head in profile (facing right) and shoulders
const shotSide = shotSvg("20 4 70 52.5", `<path d="M52 12C40 12 33 20 34 30C34 36 36 42 40 45L40 48"/><path d="M52 12C62 12 67 20 66 28L69.5 36L65.5 38.2L67 42L64.5 44C64.8 47 62 49 58 49H49"/><path d="M54.5 26.4q3-1.8 6.2-.2"/><path d="M55 30.4q2.6-1.6 5 0q-2.6 1.4-5 0"/><path d="M40 48l-1 7"/><path d="M34 31C31 30 31 36 35 37"/><path d="M65.5 22C58 14 44 15 39.5 29"/><path d="M58 49v6.5"/>`);

const SHOTS = {
  ecu: { label: "Extreme close-up", svg: shotCrop("32 17 36 27"), re: /extreme(?:ly)?[ -]close[ -]?up|\becu\b/i },
  cu: { label: "Close-up", svg: shotCrop("26 11 48 36"), re: /(?<!extreme[ -])(?<!extremely[ -])(?<!medium[ -])close[ -]?up(?!\s*shot\b[^.\n]{0,4}medium)/i },
  mcu: { label: "Medium close-up", svg: shotCrop("10 8 80 60"), re: /medium[ -]close[ -]?up|\bmcu\b/i },
  ms: { label: "Medium shot", svg: shotCrop("-26 6 152 114"), re: /(?<!close[ -]?up[ ,-]{0,3})\b(?:medium|mid)[ -](?:shot|angle)\b|\bwaist[ -]up\b/i },
  cowboy: { label: "Medium long shot", svg: shotCrop("-48 4 197 148"), re: /medium[ -]long|cowboy|knees?[ -]up/i },
  ls: { label: "Long shot", svg: shotCrop("-93 -4 287 215"), re: /(?<!extreme[ -])(?<!extremely[ -])\b(?:long|full|wide)[ -](?:\d\/\d[ -])?(?:shot|front shot|body)\b|\bfull[ -]front\b/i },
  els: { label: "Extreme long shot", svg: shotFar, re: /extreme(?:ly)?[ -](?:long|wide)|horizontal shot|establishing|aerial view/i },
  high: { label: "High angle", svg: shotAngle(36, 18), re: /high[ -]?angle|from above|looking down/i },
  low: { label: "Low angle", svg: shotAngle(36, 124), re: /low[ -]?angle|from below|looking up at/i },
  eye: { label: "Eye level", svg: shotAngle(36, 62), re: /eye[ -]level/i },
  bird: { label: "Bird's-eye view", svg: shotSvg("0 0 200 150", `<circle cx="150" cy="95" r="11"/><path d="M128 114C132 104 168 104 172 114"/><path class="faint" d="M10 135H190"/>` + shotCamera(150, 22, 150, 95, [138, 90], [162, 90])), re: /bird'?s?[ -]eye|overhead|top[ -]down/i },
  ots: { label: "Over the shoulder", svg: shotOts, re: /over[ -]the[ -]shoulder|\bots\b/i },
  side: { label: "Side view", svg: shotSide, re: /side[ -]view|profile\b/i },
};
const SHOT_ORDER = ["els", "ls", "cowboy", "ms", "mcu", "cu", "ecu", "high", "low", "eye", "bird", "ots", "side"];

// which shots does this frame text mention? (only description lines; dialogue is never searched)
function shotsIn(body) {
  const text = String(body || "").split(/\n/).filter((l) => !/^\s*[-–—]/.test(l) && !(typeof speakerOf === "function" && speakerOf(l.trim()) && l.trim()[0] !== "\\")).join(" ");
  return SHOT_ORDER.filter((k) => SHOTS[k].re.test(text));
}
function shotRefs(body) {
  const keys = shotsIn(body);
  return keys.length ? `<div class="shots">${keys.map((k) => `<figure class="shot"><div class="shot-box">${SHOTS[k].svg}</div><figcaption>${SHOTS[k].label}</figcaption></figure>`).join("")}</div>` : "";
}
