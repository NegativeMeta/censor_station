export function Header() {
  return <header className="topbar">
    <img className="station-name" src="/assets/pixel/station.svg" alt="Censor Station" />
    <label className="language-switch"><span data-i18n="language.label">Idioma</span><select id="language-select" data-i18n-aria-label="language.label" aria-label="Idioma"><option value="es">ES</option><option value="en">EN</option><option value="ja">日本語</option><option value="zh">中文</option></select></label>
  </header>;
}
