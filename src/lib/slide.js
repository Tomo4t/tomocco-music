// Sliding selection pill for segmented controls: the highlight glides to the picked option.
import { useLayoutEffect } from 'react';

export function useSlidePill(ref, value) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const place = () => {
      const on = el.querySelector(':scope > button.on');
      if (!on) return el.style.setProperty('--pw', '0px');
      el.style.setProperty('--px', on.offsetLeft + 'px');
      el.style.setProperty('--py', on.offsetTop + 'px');
      el.style.setProperty('--pw', on.offsetWidth + 'px');
      el.style.setProperty('--ph', on.offsetHeight + 'px');
    };
    place();
    // first placement shouldn't animate in from the left
    if (!el.classList.contains('pill-ready')) requestAnimationFrame(() => el.classList.add('pill-ready'));
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
  }, [value]);
}
