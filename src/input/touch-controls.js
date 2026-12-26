// Connects the on-screen controls to the emulated gamepad.

// [selector, gamepad button(s)]
const BUTTONS = [
  [".menu", 9],
  [".car.getIn", 3],
  [".run", 0],
  [".fist", 1],
  [".drift", 5],
  [".jump", 2],
  [".mobile", 4],
  [".job", 11],
  [".radio", 4],
  [".weapon", 7],
  [".camera", 8],
  [".horn", 10],
  [".fireRight", [1, 7]],
  [".fireLeft", [1, 6]],
];

const touchControl = (selector) => document.querySelector(`.touch-control${selector}`);

const joystick = (id, dragDistance, xAxisIndex, yAxisIndex) => ({
  directions: { up: true, down: true, left: true, right: true },
  dragDistance,
  tapTarget: document.getElementById(id),
  lockTargetWhilePressed: true,
  xAxisIndex,
  yAxisIndex,
  swapAxes: false,
  invertX: false,
  invertY: false,
});

// Opening the menu leaves fullscreen so the browser bars are reachable again;
// going back to the game returns to it.
function followMenuFullscreen() {
  touchControl(".menu").addEventListener("pointerdown", () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  });
  new MutationObserver(() => {
    if (document.body.dataset.stateMenu === "0" && !document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    }
  }).observe(document.body, { attributes: true, attributeFilter: ["data-state-menu"] });
}

export function connectTouchControls(emulator) {
  emulator.AddEmulatedGamepad(0, true);
  emulator.AddDisplayJoystickEventListeners(0, [
    joystick("move", 85, 0, 1),
    joystick("look", 100, 2, 3),
  ]);
  emulator.AddDisplayButtonEventListeners(
    0,
    BUTTONS.map(([selector, buttons]) => ({
      buttonIndexes: buttons,
      lockTargetWhilePressed: false,
      tapTarget: touchControl(selector),
    })),
  );
  followMenuFullscreen();
}
