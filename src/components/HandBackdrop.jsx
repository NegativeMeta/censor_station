import hand from "../assets/censor-hand-flowers.webp";

export function HandBackdrop() {
  return <div className="station-welcome">
    <img className="station-hand" src={hand} alt="" draggable={false} />
    <button type="button" className="station-open" onClick={() => document.getElementById("choose-single").click()}>
      <svg width="22" height="18" viewBox="0 0 22 18" aria-hidden="true" fill="currentColor">
        <path d="M0 2h2V0h7v2h2v1h8v2H5v2H3v4H2v4H0zM6 7h16v3h-1v4h-1v3H3v-3h1v-4h2z"/>
      </svg>
      <span data-i18n="canvas.openFile">Open file</span>
    </button>
  </div>;
}
