/*
 * clipboard.js — 复制文本到剪贴板。
 * 优先 navigator.clipboard（HTTPS / localhost 安全上下文），
 * 失败或不可用时回退到隐藏 textarea + execCommand，兼容 http 局域网访问。
 */
(function (root) {
  'use strict';

  function fallbackCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, ta.value.length);
      var ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e) {
      return false;
    }
  }

  function copyText(text) {
    var value = String(text == null ? '' : text);
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(value).then(function () {
        return true;
      }, function () {
        return fallbackCopy(value);
      });
    }
    return Promise.resolve(fallbackCopy(value));
  }

  root.ClipboardUtil = { copyText: copyText };
})(typeof window !== 'undefined' ? window : this);
