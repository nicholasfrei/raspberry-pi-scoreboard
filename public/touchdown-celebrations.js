// Original, bundled illustrations, not official mascot artwork or game footage.
// Match league + ESPN ID, never a partial name or the selected favorite alone.
export const CELEBRATION_TEAMS = [
  { key: "texas", league: "college-football", id: "251", location: "Texas", mascot: "Longhorns", abbreviation: "TEX", color: "#BF5700", chant: "HOOK ’EM HORNS!", description: "Bevo trots in and raises his horns" },
  { key: "texas-am", league: "college-football", id: "245", location: "Texas A&M", mascot: "Aggies", abbreviation: "TAMU", color: "#500000", chant: "GIG ’EM, AGGIES!", description: "The Aggie cannon fires a touchdown salute" },
  { key: "arkansas", league: "college-football", id: "8", location: "Arkansas", mascot: "Razorbacks", abbreviation: "ARK", color: "#A41F35", logo: "/assets/arkansas.png", chant: "WOO PIG SOOIE!", description: "A Razorback charges in for Woo Pig Sooie" },
  { key: "dallas", league: "nfl", id: "6", location: "Dallas", mascot: "Cowboys", abbreviation: "DAL", color: "#003594", logo: "/assets/cowboys.png", chant: "HOW ’BOUT THEM COWBOYS!", description: "A stylized Zeke number 21 jumps into a red Salvation Army kettle" },
];

const ground = '<ellipse cx="285" cy="231" rx="222" ry="13" fill="#000" opacity=".22"/>';
const ART_VIEWBOX = { texas: "75 15 450 240", "texas-am": "65 0 440 250", arkansas: "75 45 440 205", dallas: "0 0 560 320" };
// Reuse one horn outline, mirrored about the face center (x = 330).
const BEVO_HORN = "M310 91C269 94 222 69 202 33C230 58 271 68 312 65Z";
function bevoLeg(x, y, far = false) {
  return `<g transform="translate(${x} ${y})"><g class="bevo-leg${far ? " is-far" : ""}" fill="${far ? "#94582d" : "#d79759"}">
    <path d="M-11-6H11L6 59H-10Z"/><path d="M-11 53H7L10 63H-14Z" fill="#fff0d6"/>
  </g></g>`;
}
function hogLeg(x, y, far = false, hind = false) {
  return `<g transform="translate(${x} ${y})"><g class="hog-leg${far ? " is-far" : ""}" fill="${far ? "#792139" : "#b92e4c"}">
    <path d="${hind ? "M-12-9L15-5L8 18L-7 32L-2 48H-22L-26 26L-12 10Z" : "M-10-9L12-8L17 48H-6L-11 20Z"}"/>
    <path d="${hind ? "M-23 43H-2L3 52H-25Z" : "M-7 43H17L21 52H-9Z"}" fill="#f2d2bd"/>
  </g></g>`;
}
const ART = {
  texas: `${ground}
    <g class="bevo-arrival" stroke="#482816" stroke-width="4" stroke-linejoin="round">
      <g class="bevo-gait">
        <path class="bevo-tail" d="M160 121Q130 109 121 150L113 169" fill="none" stroke-linecap="round"/>
        ${bevoLeg(198, 155, true)}${bevoLeg(286, 155, true)}
        <path d="M146 132Q147 103 179 98L264 96Q291 94 312 116L325 153Q315 182 276 182H178Q139 180 146 132Z" fill="#c97735"/>
        <path d="M184 100Q210 92 239 98L235 143L205 177H177Q159 158 166 131Z" fill="#f7ead6" stroke="none"/>
        <path d="M262 97Q280 96 293 107L291 154L275 175L257 167Z" fill="#f7ead6" stroke="none"/>
        ${bevoLeg(176, 160)}${bevoLeg(306, 160)}
        <g class="bevo-head">
          <g class="bevo-horns" fill="#fff1d2">
            <path class="bevo-horn--left" d="${BEVO_HORN}"/>
            <path class="bevo-horn--right" d="${BEVO_HORN}" transform="translate(660 0) scale(-1 1)"/>
          </g>
          <path d="M308 86L278 85L301 111M352 86L382 85L359 111" fill="#c97735"/>
          <path d="M310 76Q330 66 350 76L361 125L347 172Q330 183 313 172L299 125Z" fill="#e9b880"/>
          <path d="M323 77H337L343 144H317Z" fill="#fff3dd" stroke="none"/>
          <path d="M313 144Q330 134 347 144L344 167Q330 178 316 167Z" fill="#f3d9b8"/>
          <path d="M309 115L317 118M343 118L351 115" stroke="#211b18" stroke-linecap="round"/>
          <circle cx="322" cy="155" r="3" fill="#482816" stroke="none"/><circle cx="338" cy="155" r="3" fill="#482816" stroke="none"/>
        </g>
      </g>
    </g>`,
  "texas-am": `${ground}
    <g class="cannon-smoke" fill="#f4f1e8"><circle cx="382" cy="95" r="29"/><circle cx="419" cy="72" r="35"/><circle cx="463" cy="89" r="30"/><circle cx="449" cy="42" r="22"/></g>
    <path class="cannon-flash" d="m350 121 18-34 7 15 34-32-14 40 29 1-50 26z" fill="#ffda74"/>
    <g class="cannon-recoil" stroke="#171e26" stroke-width="6" stroke-linejoin="round">
      <path d="m116 199 92-58 87 30 55 38H122" fill="#773e32"/>
      <path d="m147 133 194-52 15 51-192 55z" fill="#d3b479"/>
      <path d="m170 128 12 54m130-93 14 51" fill="none" stroke="#8a7047"/>
      <ellipse cx="350" cy="107" rx="13" ry="27" transform="rotate(-16 350 107)" fill="#24272c" stroke="#e9cf95"/>
      <path d="m119 194-35 22h90" fill="none" stroke="#d3b479" stroke-width="12"/>
      <circle cx="233" cy="188" r="43" fill="#500000" stroke="#d3b479" stroke-width="9"/>
      <path d="M233 148v80m-40-40h80m-68-28 56 56m0-56-56 56" stroke="#d3b479" stroke-width="5"/>
      <circle cx="233" cy="188" r="10" fill="#e9cf95"/>
    </g>`,
  arkansas: `${ground}
    <g class="hog-dust" fill="#e4c3a0" opacity="0"><circle cx="118" cy="218" r="14"/><circle cx="91" cy="223" r="9"/><circle cx="143" cy="226" r="8"/></g>
    <g class="hog-charge" stroke="#491323" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">
      <g class="hog-gait">
        <path class="hog-tail" d="M145 137Q111 130 111 115Q111 105 121 108Q131 111 124 120Q115 129 105 123" fill="none" stroke="#e98a98"/>
        ${hogLeg(176, 169, true, true)}${hogLeg(284, 167, true)}
        <path d="M139 145Q137 118 160 106L174 99L183 104L196 93L206 99L219 88L230 96L244 89L257 99L270 96Q292 99 301 118L320 139L332 159L318 182Q289 195 245 188L181 185Q140 181 139 145Z" fill="#ad2643"/>
        <path d="M164 121Q155 144 168 166Q182 178 205 177L238 178Q205 188 179 181Q141 176 146 145Q147 127 164 121Z" fill="#8b1e36" stroke="none"/>
        <path d="M259 108Q286 114 291 139Q294 159 280 178" fill="none" stroke="#ca435b" stroke-width="9"/>
        ${hogLeg(199, 171, false, true)}${hogLeg(314, 171)}
        <g class="hog-head">
          <path d="M302 120Q332 108 353 130L371 145L403 150Q416 154 415 172L401 186L369 194L341 182L317 174Z" fill="#c63751"/>
          <path d="M332 127L335 89Q357 98 367 128L351 139Z" fill="#ba2e49"/>
          <path d="M340 119L341 102L355 124Z" fill="#ed8e9c" stroke="none"/>
          <path d="M392 149L410 153L416 174L399 184L389 177Z" fill="#e47a8c"/>
          <path d="M354 174Q371 183 390 176" fill="none" stroke-width="3"/>
          <path d="M365 181Q378 183 386 165Q391 187 376 198Z" fill="#fff2de" stroke="#fff2de" stroke-width="2"/>
          <path d="M338 134L352 139" stroke="#ffe8df" stroke-width="6"/>
          <circle cx="347" cy="140" r="3.5" fill="#211b24" stroke="none"/>
          <path d="M399 160L401 166M407 158L409 164" stroke="#70233a" stroke-width="3"/>
        </g>
      </g>
    </g>`,
  dallas: `<ellipse cx="301" cy="307" rx="238" ry="10" fill="#000" opacity=".22"/>
    <g class="kettle-back">
      <path d="M365 222V135Q365 109 391 109H469Q495 109 495 135V222" fill="none" stroke="#b6c4d2" stroke-width="7"/>
      <ellipse cx="430" cy="226" rx="84" ry="21" fill="#691d2b" stroke="#ff8e88" stroke-width="4"/>
    </g>
    <!-- Local player coordinates are anchored at the feet. Land only after centering over the opening. -->
    <g class="zeke-jump">
      <g stroke="#171e26" stroke-width="3.5" stroke-linejoin="round">
        <g transform="translate(-16 -62)"><g class="zeke-leg zeke-leg--left">
          <path d="M0 0L-13 28" fill="none" stroke="#af7651" stroke-width="16" stroke-linecap="round"/>
          <g transform="translate(-13 28)"><g class="zeke-calf zeke-calf--left">
            <path d="M0 0L5 29" fill="none" stroke="#af7651" stroke-width="16" stroke-linecap="round"/>
            <path class="zeke-shoe" d="M-5 23H11L18 32H-9Z" fill="#f1f5f9"/>
          </g></g>
        </g></g>
        <g transform="translate(16 -62)"><g class="zeke-leg zeke-leg--right">
          <path d="M0 0L13 28" fill="none" stroke="#af7651" stroke-width="16" stroke-linecap="round"/>
          <g transform="translate(13 28)"><g class="zeke-calf zeke-calf--right">
            <path d="M0 0L-5 29" fill="none" stroke="#af7651" stroke-width="16" stroke-linecap="round"/>
            <path class="zeke-shoe" d="M-13 23H11L16 32H-16Z" fill="#f1f5f9"/>
          </g></g>
        </g></g>
        <path d="M-29-79H29L27-55H5L0-66L-5-55H-27Z" fill="#b6c4d2"/>
        <g class="zeke-arm zeke-arm--left"><path d="M-25-125L-51-111L-66-141" fill="none" stroke="#af7651" stroke-width="15" stroke-linecap="round"/></g>
        <g class="zeke-arm zeke-arm--right"><path d="M25-125L48-111L64-143" fill="none" stroke="#af7651" stroke-width="15" stroke-linecap="round"/></g>
        <path d="M-24-133L-40-118L-28-76H28L40-118L24-133Z" fill="#f1f5f9"/>
        <path d="M-35-117L-24-112M24-112L35-117" stroke="#003594" stroke-width="7"/>
        <path d="M-10-144V-130Q0-123 10-130V-144" fill="#af7651"/>
        <path d="M-18-156Q-18-177 0-177T19-156L14-139Q0-127-14-140Z" fill="#af7651"/>
        <path d="M-21-156Q-25-184 0-184Q26-184 22-156L12-170L-11-167Z" fill="#24272c"/>
        <path d="M-12-144L0-138L13-145L9-132H-8Z" fill="#24272c" stroke="none"/>
      </g>
      <text x="0" y="-87" fill="#003594" font-family="Arial, sans-serif" font-size="33" font-weight="900" text-anchor="middle">21</text>
    </g>
    <g class="kettle-front">
      <path d="M346 226A84 21 0 0 0 514 226L498 298Q430 326 362 298Z" fill="#d83942" stroke="#ff8e88" stroke-width="4"/>
      <path d="M364 251Q430 270 496 251" fill="none" stroke="#f56a6a" stroke-width="4"/>
      <path d="M415 262H446V289L430 302L415 289Z" fill="#fff4e9"/>
      <path d="M421 272H440M421 279H440M425 286H436" stroke="#bd293a" stroke-width="3"/>
    </g>
    <path class="kettle-spark" d="M329 204L311 190M323 226H301M523 201L540 184M530 225H550" fill="none" stroke="#f6d792" stroke-width="5" stroke-linecap="round"/>`,
};

export function touchdownCelebration(event, game) {
  if (event?.kind !== "touchdown" || event.teamId == null) return null;
  const team = [game?.selectedTeam, game?.opponent].find((item) => item && String(item.id) === String(event.teamId));
  if (!team) return null;
  return CELEBRATION_TEAMS.find((profile) => profile.league === game.league && profile.id === String(team.id)) ?? null;
}

export function renderTouchdownCelebration(overlay, event, game) {
  const slot = overlay.querySelector(".touchdown-celebration");
  const profile = touchdownCelebration(event, game);
  slot.replaceChildren();
  slot.removeAttribute("aria-label");
  slot.hidden = !profile;
  delete overlay.dataset.celebration;
  if (!profile) return;
  overlay.dataset.celebration = profile.key;
  slot.setAttribute("aria-label", profile.description);
  // Only bundled, trusted markup is inserted here. Feed text is never SVG/HTML.
  slot.innerHTML = `<svg viewBox="${ART_VIEWBOX[profile.key]}" aria-hidden="true">${ART[profile.key]}</svg><figcaption></figcaption>`;
  slot.querySelector("figcaption").textContent = profile.chant;
}

/** Synthetic, offline preview. Never alter live scores or attribute a real play. */
export function celebrationPreview(key) {
  const profile = CELEBRATION_TEAMS.find((item) => item.key === key) ?? CELEBRATION_TEAMS[0];
  const team = { ...profile, name: `${profile.location} ${profile.mascot}`, score: 20 };
  const game = {
    id: `celebration-${profile.key}`, league: profile.league, state: "live", status: "Preview",
    homeAway: "home", kickoffAt: "2026-09-01T00:00:00Z", venue: "Illustration preview · sample matchup",
    period: 4, clock: "2:14", ball: null, possessionTeamId: null, drives: [], plays: [], leaders: [],
    selectedTeam: team,
    opponent: { id: "sample-opponent", location: "Visitors", name: "Sample Opponent", mascot: "Visitors", abbreviation: "OPP", score: 17, color: "#334155" },
  };
  return { team, spotlight: game, event: { kind: "touchdown", teamId: team.id }, timeZone: "America/Chicago" };
}
