// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { findSearchInput, isTypingTarget } from './hotkeys';

describe('горячие клавиши (v1.4.0)', () => {
  it('в поле ввода «/» печатается, а не перехватывается', () => {
    const input = document.createElement('input');
    expect(isTypingTarget(input)).toBe(true);
    const textarea = document.createElement('textarea');
    expect(isTypingTarget(textarea)).toBe(true);
    expect(isTypingTarget(document.body)).toBe(false);
    const div = document.createElement('div');
    div.contentEditable = 'true';
    expect(isTypingTarget(div)).toBe(true);
  });

  it('поиск находится по aria-label', () => {
    document.body.innerHTML = '<input aria-label="Поиск" />';
    expect(findSearchInput()?.getAttribute('aria-label')).toBe('Поиск');
    document.body.innerHTML = '';
    expect(findSearchInput()).toBeNull();
  });
});
