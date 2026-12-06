/**
 * Delayed hover tooltips ("Learn-on-the-go") with clean positioning for narrow Side Panels.
 */
export function initTooltipSystem(getEnabled) {
  const tip = document.createElement('div');
  tip.id = 'agyTooltip';
  tip.className = 'hover-tooltip hidden';
  tip.setAttribute('role', 'tooltip');
  document.body.appendChild(tip);

  let timer = null;
  let activeEl = null;

  function hide() {
    clearTimeout(timer);
    activeEl = null;
    tip.classList.add('hidden');
  }

  function showFor(target) {
    if (!getEnabled()) return;
    const text = target?.getAttribute('data-tooltip');
    if (!text) return;

    tip.textContent = text;
    tip.classList.remove('hidden');

    const rect = target.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect();
    const pad = 8;
    let left = rect.left + rect.width / 2 - tipRect.width / 2;
    left = Math.max(pad, Math.min(left, window.innerWidth - tipRect.width - pad));

    let top = rect.bottom + 8;
    if (top + tipRect.height > window.innerHeight - pad) {
      top = Math.max(pad, rect.top - tipRect.height - 8);
    }

    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
  }

  document.addEventListener('mouseover', (e) => {
    const target = e.target.closest?.('[data-tooltip]');
    if (!target) {
      hide();
      return;
    }
    if (target === activeEl) return;
    hide();
    activeEl = target;
    timer = setTimeout(() => showFor(target), 420);
  });

  document.addEventListener('mouseout', (e) => {
    if (!activeEl) return;
    const related = e.relatedTarget;
    if (!related || !activeEl.contains(related)) {
      hide();
    }
  });

  document.addEventListener('scroll', hide, true);
  document.addEventListener('click', hide);
}
