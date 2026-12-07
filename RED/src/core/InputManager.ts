export class InputManager {
  private readonly keys = new Set<string>();
  private pointerDeltaX = 0;
  private pointerDeltaY = 0;
  private touchMoveX = 0;
  private touchMoveY = 0;
  private joystickPointer: number | null = null;
  private joystickCenter: { x: number; y: number } | null = null;
  private joystickRadius = 1;
  private mouseLookActive = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private readonly touchStart = new Map<number, { x: number; y: number }>();
  private readonly touchActionListeners = new Map<HTMLElement, (event: PointerEvent) => void>();
  attackPressed = false;
  heavyAttackPressed = false;
  jumpPressed = false;
  blockHeld = false;
  interactPressed = false;
  spiritPressed = false;
  castPressed = false;
  dodgePressed = false;
  eruptionPressed = false;
  inventoryPressed = false;
  cameraPressed = false;
  sprintHeld = false;

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    this.keys.add(event.code);
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
    if (event.code === 'Space') this.jumpPressed = true;
    if (event.code === 'KeyF' && !event.repeat) this.heavyAttackPressed = true;
    if (event.code === 'KeyE') this.interactPressed = true;
    if (event.code === 'KeyQ') this.spiritPressed = true;
    if (event.code === 'KeyR') this.castPressed = true;
    if (event.code === 'KeyC') this.dodgePressed = true;
    if (event.code === 'KeyT' && !event.repeat) this.eruptionPressed = true;
    if (event.code === 'KeyI') this.inventoryPressed = true;
    if (event.code === 'KeyV') this.cameraPressed = true;
  };
  private readonly onKeyUp = (event: KeyboardEvent): void => { this.keys.delete(event.code); };
  private readonly onPointerDown = (event: PointerEvent): void => {
    const target = event.target as HTMLElement;
    const joystick = target.closest<HTMLElement>('.joystick');
    if (joystick) {
      if (this.joystickPointer !== null) return;
      const bounds = joystick.getBoundingClientRect();
      this.joystickPointer = event.pointerId;
      this.joystickCenter = { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
      this.joystickRadius = Math.max(1, Math.min(bounds.width, bounds.height) * 0.34);
      try {
        joystick.setPointerCapture(event.pointerId);
      } catch {
        // The global pointer listeners still handle release if capture is unavailable.
      }
      this.updateJoystick(event.clientX, event.clientY);
    } else if (target.closest('.touch-controls')) {
      return;
    } else if (event.pointerType === 'mouse' && event.target === this.pointerLockElement) {
      this.mouseLookActive = true;
      this.lastMouseX = event.clientX;
      this.lastMouseY = event.clientY;
    } else if (event.pointerType !== 'mouse') {
      this.touchStart.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
  };
  private readonly onPointerMove = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' && document.pointerLockElement === this.pointerLockElement) {
      this.pointerDeltaX += event.movementX;
      this.pointerDeltaY += event.movementY;
    } else if (event.pointerType === 'mouse' && this.mouseLookActive) {
      this.pointerDeltaX += event.clientX - this.lastMouseX;
      this.pointerDeltaY += event.clientY - this.lastMouseY;
      this.lastMouseX = event.clientX;
      this.lastMouseY = event.clientY;
    } else if (this.joystickPointer === event.pointerId) {
      this.updateJoystick(event.clientX, event.clientY);
    } else if (event.pointerType !== 'mouse' && this.touchStart.has(event.pointerId)) {
      const start = this.touchStart.get(event.pointerId)!;
      this.pointerDeltaX += event.clientX - start.x;
      this.pointerDeltaY += event.clientY - start.y;
      this.touchStart.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
  };
  private readonly onPointerEnd = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse') this.mouseLookActive = false;
    this.endPointer(event.pointerId);
  };
  private readonly onContextMenu = (event: MouseEvent): void => { event.preventDefault(); };
  private readonly onBlur = (): void => this.releaseAll();
  private readonly onVisibilityChange = (): void => {
    if (document.visibilityState !== 'visible') this.releaseAll();
  };
  private readonly onOrientationChange = (): void => this.releaseAll();

  constructor(private readonly element: HTMLElement, private readonly pointerLockElement: HTMLElement = element) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerEnd);
    window.addEventListener('pointercancel', this.onPointerEnd);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('orientationchange', this.onOrientationChange);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    this.element.addEventListener('contextmenu', this.onContextMenu);
  }

  private updateJoystick(clientX: number, clientY: number): void {
    const joystick = this.element.querySelector<HTMLElement>('.joystick');
    if (!joystick) return;
    const bounds = joystick.getBoundingClientRect();
    this.joystickCenter = { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
    this.joystickRadius = Math.max(1, Math.min(bounds.width, bounds.height) * 0.34);
    const deltaX = clientX - this.joystickCenter.x;
    const deltaY = clientY - this.joystickCenter.y;
    const distance = Math.hypot(deltaX, deltaY);
    const limitedDistance = Math.min(distance, this.joystickRadius);
    const magnitude = limitedDistance / this.joystickRadius;
    const deadZone = 0.14;
    const response = magnitude <= deadZone ? 0 : (magnitude - deadZone) / (1 - deadZone);
    const directionX = distance > 0 ? deltaX / distance : 0;
    const directionY = distance > 0 ? deltaY / distance : 0;
    this.touchMoveX = directionX * response;
    this.touchMoveY = directionY * response;
    const thumb = this.element.querySelector<HTMLElement>('.joystick-thumb');
    if (thumb) {
      thumb.style.transform = `translate(calc(-50% + ${directionX * limitedDistance}px), calc(-50% + ${directionY * limitedDistance}px))`;
    }
  }

  private endPointer(id: number): void {
    this.touchStart.delete(id);
    if (this.joystickPointer === id) {
      this.joystickPointer = null;
      this.joystickCenter = null;
      this.touchMoveX = 0;
      this.touchMoveY = 0;
      const thumb = this.element.querySelector<HTMLElement>('.joystick-thumb');
      if (thumb) thumb.style.transform = 'translate(-50%, -50%)';
    }
  }

  private releaseAll(): void {
    this.keys.clear();
    if (this.joystickPointer !== null) this.endPointer(this.joystickPointer);
    this.touchStart.clear();
    this.pointerDeltaX = 0;
    this.pointerDeltaY = 0;
    this.mouseLookActive = false;
  }

  isDown(code: string): boolean {
    return this.keys.has(code);
  }

  move(): { x: number; y: number } {
    const x = Number(this.isDown('KeyD') || this.isDown('ArrowRight'))
      - Number(this.isDown('KeyA') || this.isDown('ArrowLeft'))
      + this.touchMoveX;
    const y = Number(this.isDown('KeyS') || this.isDown('ArrowDown'))
      - Number(this.isDown('KeyW') || this.isDown('ArrowUp'))
      + this.touchMoveY;
    const length = Math.hypot(x, y);
    return length > 1 ? { x: x / length, y: y / length } : { x, y };
  }

  takeLookDelta(): { x: number; y: number } {
    const result = { x: this.pointerDeltaX, y: this.pointerDeltaY };
    this.pointerDeltaX = 0;
    this.pointerDeltaY = 0;
    return result;
  }

  attachTouchAction(button: HTMLElement, action: () => void): void {
    const previous = this.touchActionListeners.get(button);
    if (previous) button.removeEventListener('pointerdown', previous);
    const listener = (event: PointerEvent): void => {
      event.preventDefault();
      action();
    };
    button.addEventListener('pointerdown', listener);
    this.touchActionListeners.set(button, listener);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerEnd);
    window.removeEventListener('pointercancel', this.onPointerEnd);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('orientationchange', this.onOrientationChange);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.element.removeEventListener('contextmenu', this.onContextMenu);
    for (const [button, listener] of this.touchActionListeners) {
      button.removeEventListener('pointerdown', listener);
    }
    this.touchActionListeners.clear();
    this.releaseAll();
  }
}
