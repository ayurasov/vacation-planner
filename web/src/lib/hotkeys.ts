// Глобальные горячие клавиши (v1.4.0, эпик «Продуманность», по образцу «По Делу»):
// «/» — фокус поиска на текущем экране; «?» — открыть руководство. Работают только
// когда фокус не в поле ввода (иначе «/» печатают в текст) и нет открытых модалок
// (модалки перехватывает v-dialog). Чистые функции + один слушатель в App.vue.
export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
}

/** Элемент поиска текущего экрана: поле с aria-label «Поиск». */
export function findSearchInput(): HTMLInputElement | null {
  return document.querySelector<HTMLInputElement>('input[aria-label="Поиск"]');
}

export function handleGlobalHotkey(e: KeyboardEvent): void {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (isTypingTarget(e.target)) return;
  if (document.querySelector('.modal-overlay')) return; // модалку ведёт v-dialog

  if (e.key === '/') {
    const input = findSearchInput();
    if (input) {
      e.preventDefault();
      input.focus();
      input.select();
    }
  }
}
