(() => {
  const dialog = document.getElementById("chart-fullscreen-dialog");
  const panel = dialog.querySelector(".chart-fullscreen-panel");
  const buttons = document.querySelectorAll(".chart-fullscreen-toggle");
  let activeChart;

  async function closeChart() {
    const state = activeChart;
    if (!state || state.closing) return;
    state.closing = true;
    await state.nativeRequest;
    if (document.fullscreenElement === panel) {
      await document.exitFullscreen().catch(() => {});
    }
    if (activeChart === state && dialog.open) dialog.close();
  }

  function restoreChart() {
    if (!activeChart) return;
    const { card, button, placeholder } = activeChart;
    activeChart = undefined;
    if (document.fullscreenElement === panel) {
      void document.exitFullscreen().catch(() => {});
    }
    placeholder.replaceWith(card);
    button.textContent = "全屏";
    button.title = "全屏查看图表";
    card.dispatchEvent(new Event("chartfullscreenchange"));
    button.focus({ preventScroll: true });
  }

  function openChart(card, button, title) {
    const placeholder = document.createElement("div");
    placeholder.setAttribute("aria-hidden", "true");
    placeholder.style.gridArea = getComputedStyle(card).gridArea;
    placeholder.style.height = card.getBoundingClientRect().height + "px";
    card.replaceWith(placeholder);
    panel.append(card);
    panel.scrollTop = 0;
    activeChart = { card, button, placeholder, native: false };
    dialog.setAttribute("aria-labelledby", title.id);
    button.textContent = "退出全屏";
    button.title = "退出全屏（Esc）";
    dialog.showModal();
    card.dispatchEvent(new Event("chartfullscreenchange"));
    button.focus({ preventScroll: true });
    if (document.fullscreenEnabled && panel.requestFullscreen && !document.fullscreenElement) {
      // The viewport-sized dialog remains available in embedded browsers.
      activeChart.nativeRequest = panel.requestFullscreen().catch(() => {});
    }
  }

  dialog.addEventListener("close", restoreChart);
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    void closeChart();
  });
  document.addEventListener("fullscreenchange", () => {
    if (!activeChart || !dialog.open) return;
    if (document.fullscreenElement === panel) {
      activeChart.native = true;
    } else if (activeChart.native) {
      dialog.close();
    }
  });

  for (const button of buttons) {
    const card = button.closest("[data-chart]");
    const title = card.querySelector(".chart-title");
    if (!title.id) title.id = card.id + "-chart-title";
    button.title = "全屏查看图表";
    button.setAttribute("aria-controls", dialog.id);
    button.addEventListener("click", () => {
      if (dialog.open) void closeChart();
      else openChart(card, button, title);
    });
  }
})();
