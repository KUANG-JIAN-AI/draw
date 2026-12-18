// Keep decorative strokes separate from the drawing and exported image.
export function setupStudio(cameraButton) {
  const intro = document.getElementById("intro");
  const silk = document.getElementById("silk");
  const lines = document.createDocumentFragment();
  for (let i = 0; i <= 84; i++) {
    const u = i / 84;
    const path = document.createElementNS(silk.namespaceURI, "path");
    path.setAttribute("d", [
      `M-60 ${180 + 370*u}`,
      `C190 ${-70 + 670*u} ${250 - 180*u} ${810 - 380*u} 530 ${662 - 98*u}`,
      `S${955 + 105*u} ${475 + 380*u} 1130 ${375 + 185*u}`,
      `S1350 ${40 + 580*u} 1510 ${345 - 175*u}`,
    ].join(" "));
    path.setAttribute("stroke-opacity", String(.18 + .65 * u ** 4));
    path.setAttribute("stroke-width", i === 84 ? "2.2" : "1");
    lines.append(path);
  }
  silk.append(lines);
  const dismiss = () => intro.remove();
  document.getElementById("startStudio").onclick = () => cameraButton.click();
  for (const id of ["skipIntro", "cameraButton", "joinRoomButton", "aiToggle", "zoomOut", "zoomIn", "zoomReset", "zoomFit"]) {
    document.getElementById(id).addEventListener("click", dismiss, { once: true });
  }
  document.querySelector(".stage").addEventListener("wheel", event => {
    if (intro.contains(event.target)) dismiss();
  }, { once: true });
}
