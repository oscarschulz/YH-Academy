;(() => {
  'use strict'

  // This classic script runs before any YHU code in the iOS bundle.
  function add(target, name, value) {
    if (target && typeof target[name] !== 'function') {
      Object.defineProperty(target, name, { configurable: true, writable: true, value })
    }
  }

  add(Object, 'hasOwn', function (object, key) {
    return Object.prototype.hasOwnProperty.call(object, key)
  })

  add(Array.prototype, 'at', function (index) {
    const length = this.length
    let offset = Math.trunc(+index || 0)
    if (offset < 0) offset += length
    return offset >= 0 && offset < length ? this[offset] : undefined
  })

  if (typeof AbortController === 'function' && typeof AbortSignal === 'function') {
    add(AbortSignal, 'timeout', function (milliseconds) {
      const delay = Number(milliseconds)
      if (!Number.isSafeInteger(delay) || delay < 0) throw new RangeError('Invalid timeout')
      const controller = new AbortController()
      setTimeout(() => controller.abort(new DOMException('Request timed out', 'TimeoutError')), Math.min(delay, 2147483647))
      return controller.signal
    })

    add(AbortSignal, 'any', function (signals) {
      const controller = new AbortController()
      const inputs = Array.from(new Set(signals))
      const listeners = new Map()
      function abortFrom(signal) {
        for (const [other, onAbort] of listeners) other.removeEventListener('abort', onAbort)
        listeners.clear()
        controller.abort(signal.reason)
      }
      const aborted = inputs.find(signal => signal.aborted)
      if (aborted) abortFrom(aborted)
      else for (const signal of inputs) {
        const onAbort = () => abortFrom(signal)
        listeners.set(signal, onAbort)
        signal.addEventListener('abort', onAbort, { once: true })
      }
      return controller.signal
    })
  }

  if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
    add(window.crypto, 'randomUUID', function () {
      const bytes = window.crypto.getRandomValues(new Uint8Array(16))
      bytes[6] = (bytes[6] & 15) | 64
      bytes[8] = (bytes[8] & 63) | 128
      const hex = Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('')
      return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
    })
  }

  window.YHShowAppDialog = function (dialog) {
    if (!dialog) return
    if (typeof dialog.showModal !== 'function') {
      dialog.setAttribute('data-yhu-dialog-polyfill', '')
      window.dialogPolyfill.registerDialog(dialog)
    }
    dialog.showModal()
  }
})()
