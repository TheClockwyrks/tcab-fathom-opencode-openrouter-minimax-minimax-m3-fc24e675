// Keyboard input. The game is keyboard-only per the spec.

export type Key = string;

export class Input {
  // Currently-held movement keys
  held = new Set<string>();
  // One-shot presses (consumed by the engine)
  pressedThisFrame = new Set<string>();

  // Map a key to a logical action
  static action(k: string): 'up' | 'down' | 'left' | 'right' | 'sonar' | 'ink' | 'pause' | 'confirm' | 'cancel' | 'mute' {
    switch (k) {
      case 'ArrowUp':
      case 'w':
      case 'W':
        return 'up';
      case 'ArrowDown':
      case 's':
      case 'S':
        return 'down';
      case 'ArrowLeft':
      case 'a':
      case 'A':
        return 'left';
      case 'ArrowRight':
      case 'd':
      case 'D':
        return 'right';
      case ' ':
      case 'Space':
        return 'sonar';
      case 'Shift':
      case 'ShiftLeft':
      case 'ShiftRight':
        return 'ink';
      case 'Escape':
      case 'p':
      case 'P':
        return 'pause';
      case 'Enter':
        return 'confirm';
      case 'Backspace':
        return 'cancel';
      case 'm':
      case 'M':
        return 'mute';
      default:
        return 'up';
    }
  }

  attach(canvas: HTMLCanvasElement) {
    canvas.tabIndex = 0;
    canvas.focus();
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    canvas.addEventListener('click', () => canvas.focus());
  }

  detach() {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
  }

  onKeyDown = (e: KeyboardEvent) => {
    if (e.repeat) {
      // Holding the key still adds to held, but doesn't re-trigger a one-shot
      this.held.add(e.key);
      // also for shift etc, e.key could be 'Shift' — but we want it to repeat
      return;
    }
    this.held.add(e.key);
    this.pressedThisFrame.add(e.key);
    // Prevent scrolling on arrow keys / space
    if (
      e.key === 'ArrowUp' ||
      e.key === 'ArrowDown' ||
      e.key === 'ArrowLeft' ||
      e.key === 'ArrowRight' ||
      e.key === ' '
    ) {
      e.preventDefault();
    }
  };

  onKeyUp = (e: KeyboardEvent) => {
    this.held.delete(e.key);
  };

  // Consume a one-shot press; returns true if pressed
  consume(key: string): boolean {
    if (this.pressedThisFrame.has(key)) {
      this.pressedThisFrame.delete(key);
      return true;
    }
    return false;
  }

  endFrame() {
    this.pressedThisFrame.clear();
  }
}
