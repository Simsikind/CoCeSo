/**
 * CoCeSo
 * Client JS - utils/touch-drag
 * Copyright (c) WRK\Coceso-Team
 *
 * Licensed under the GNU General Public License, version 3 (GPL-3.0)
 * Redistributions of files must retain the above copyright notice.
 *
 * @copyright Copyright (c) 2026 WRK\Coceso-Team
 * @link https://github.com/wrk-fmd/CoCeSo
 * @license GPL-3.0 http://opensource.org/licenses/GPL-3.0
 */

/**
 * Makes the jQuery UI mouse interactions (draggable, sortable, resizable) usable with touch and pen input.
 *
 * Items have to be held for a short time before they can be dragged, so scrolling and tapping still work as usual.
 * Dialogs are moved and resized immediately, but only by their title bar and resize handles.
 *
 * @module utils/touch-drag
 * @param {module:jquery} $
 */
define(["jquery", "jquery-ui/widgets/mouse"], function($) {
  "use strict";

  var HOLD_DELAY = 300, MOVE_TOLERANCE = 10,
    DIALOG_HANDLES = ".ui-dialog-titlebar, .ui-resizable-handle",
    proto = $.ui.mouse.prototype, _mouseInit = proto._mouseInit, _mouseDown = proto._mouseDown,
    _mouseDestroy = proto._mouseDestroy, gesture = null;

  /**
   * Send a mouse event with the position of the touch
   *
   * @returns {boolean} The event has been handled by a widget
   */
  function sendMouseEvent(type, target, point) {
    return !target.dispatchEvent(new MouseEvent(type, {
      bubbles: true, cancelable: true, view: window, detail: 1, button: 0, buttons: type === "mouseup" ? 0 : 1,
      screenX: point.screenX, screenY: point.screenY, clientX: point.clientX, clientY: point.clientY
    }));
  }

  function findTouch(event) {
    return $.grep($.makeArray(event.changedTouches), function(touch) {
      return touch.identifier === gesture.id;
    })[0];
  }

  /**
   * Hand over to jQuery UI
   */
  function activate() {
    if (gesture.isDialog) {
      // Required by resizable to detect the direction
      sendMouseEvent("mouseover", gesture.target, gesture.start);
    }
    if (sendMouseEvent("mousedown", gesture.target, gesture.start)) {
      gesture.active = true;
      $(gesture.element).addClass("touch-drag-active");
    } else {
      finish();
    }
  }

  function finish() {
    clearTimeout(gesture.timer);
    $(gesture.element).removeClass("touch-drag-active");
    gesture.target.removeEventListener("touchmove", onMove);
    gesture.target.removeEventListener("touchend", onEnd);
    gesture.target.removeEventListener("touchcancel", onCancel);
    gesture = null;
  }

  function onMove(event) {
    var touch = gesture && findTouch(event);
    if (!touch) {
      return;
    }

    var distance = Math.max(Math.abs(touch.clientX - gesture.start.clientX), Math.abs(touch.clientY - gesture.start.clientY));
    if (!gesture.active) {
      if (distance > MOVE_TOLERANCE) {
        // Moved before the hold delay has passed: This is scrolling
        finish();
      }
      return;
    }

    // Do not scroll while dragging
    event.preventDefault();
    if (gesture.moved || gesture.isDialog || distance > MOVE_TOLERANCE) {
      gesture.moved = true;
      gesture.last = touch;
      // Not sent to the target, because that might have been replaced by an update in the meantime
      sendMouseEvent("mousemove", document, touch);
    }
  }

  function onEnd(event) {
    var touch = gesture && findTouch(event);
    if (!touch) {
      return;
    }

    var ended = gesture;
    finish();
    if (ended.active) {
      sendMouseEvent("mouseup", document, touch);
      if (ended.moved) {
        event.preventDefault();
      } else if (ended.menuSuppressed) {
        // The browser does not send a click after a long press
        event.preventDefault();
        ended.target.click();
      }
    }
  }

  /**
   * The browser or system aborted the touch: Nothing must be dropped
   */
  function onCancel(event) {
    if (gesture && findTouch(event)) {
      abort();
    }
  }

  function abort() {
    var aborted = gesture;
    finish();
    if (aborted.active) {
      var point = aborted.isDialog ? aborted.last : {screenX: -9999, screenY: -9999, clientX: -9999, clientY: -9999};
      if (aborted.widget.widgetName === "sortable" && aborted.widget.dragging) {
        resetSortable(aborted.widget);
      } else if (aborted.moved && !aborted.isDialog) {
        // Leave all drop targets first
        sendMouseEvent("mousemove", document, point);
      }
      sendMouseEvent("mouseup", document, point);
    }
  }

  /**
   * Move the placeholder back to the initial position, because sortable("cancel") would still save the new order
   */
  function resetSortable(widget) {
    var position = widget.domPosition;
    if (position.prev) {
      $(position.prev).after(widget.placeholder);
    } else {
      $(position.parent).prepend(widget.placeholder);
    }
    widget.currentContainer = widget;
  }

  function onStart(widget, event) {
    if (gesture) {
      if (event.touches.length > 1) {
        // Additional finger, e.g. for zooming
        abort();
        return;
      }
      if (gesture.event === event) {
        // Already handled by an inner widget
        return;
      }
      // End of the previous touch has been missed
      abort();
    }

    var isDialog = widget.element.hasClass("ui-dialog"), target = event.target, touch = event.changedTouches[0];
    if (event.touches.length > 1 || widget.options.disabled || $(target).closest(widget.options.cancel).length
      || (isDialog && !$(target).closest(DIALOG_HANDLES).length)) {
      return;
    }

    gesture = {event: event, id: touch.identifier, widget: widget, element: widget.element[0], target: target,
      start: touch, last: touch, isDialog: isDialog, active: false, moved: false, menuSuppressed: false};
    // Touch events are always sent to the initial target, even if it is removed from the document
    target.addEventListener("touchmove", onMove, {passive: false});
    target.addEventListener("touchend", onEnd);
    target.addEventListener("touchcancel", onCancel);

    if (isDialog) {
      activate();
    } else {
      gesture.timer = setTimeout(activate, HOLD_DELAY);
    }
  }

  // Long press must neither open the context menu nor start the drag&drop of the browser
  document.addEventListener("contextmenu", function(event) {
    if (gesture && gesture.active) {
      gesture.menuSuppressed = true;
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);
  document.addEventListener("dragstart", function(event) {
    if (gesture) {
      event.preventDefault();
    }
  }, true);

  proto._mouseInit = function() {
    var self = this;
    this._touchStartHandler = function(event) {
      onStart(self, event);
    };
    this.element[0].addEventListener("touchstart", this._touchStartHandler, {passive: true});
    // Browsers only wait for our decision about scrolling if there is a non-passive listener before the touch starts
    this._touchMoveHandler = $.noop;
    this.element[0].addEventListener("touchmove", this._touchMoveHandler, {passive: false});
    _mouseInit.call(this);
  };

  proto._mouseDown = function(event) {
    var alreadyHandled = event.isDefaultPrevented(), result = _mouseDown.call(this, event);
    if (gesture && !alreadyHandled && event.isDefaultPrevented()) {
      // With nested widgets, not necessarily the innermost one takes the element
      gesture.widget = this;
    }
    return result;
  };

  proto._mouseDestroy = function() {
    if (gesture && gesture.widget === this) {
      abort();
    }
    this.element[0].removeEventListener("touchstart", this._touchStartHandler);
    this.element[0].removeEventListener("touchmove", this._touchMoveHandler);
    _mouseDestroy.call(this);
  };
});
