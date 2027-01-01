const own = new WeakSet<Element>();

export const showCutText = () => {
  const read = (event: Event) => {
    const node = (event.target as Element).closest?.<HTMLElement>('.cut');
    if (!node || (node.title && !own.has(node))) return;
    if (node.scrollWidth > node.clientWidth + 1) {
      node.title = node.textContent ?? '';
      own.add(node);
    } else if (own.has(node)) {
      node.removeAttribute('title');
      own.delete(node);
    }
  };
  document.addEventListener('pointerover', read, { passive: true });
  return () => document.removeEventListener('pointerover', read);
};
