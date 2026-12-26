var statusElement = document.getElementById("status");
var progressElement = document.getElementById("progress");
var spinnerElement = document.getElementById('spinner');
const loadingScreen = document.querySelector('.loading-screen');
var data_content;
var wasm_content;

const params = new URLSearchParams(window.location.search);

// Base URLs
// The engine binary requests /vcsky/ files by absolute URL; keep them same-origin.
const replaceFetch = (str) => str.replace(/^https?:\/\/[^/]+\/vcsky\//, "/vcsky/")
const replaceBR = "/vcbr/"

// Configurable mode - show settings UI before play
const configurableMode = params.get('configurable') === "1";

// Settings that can be configured via URL or UI
let autoFullScreen = params.get('fullscreen') !== "0";
// The setup switch is remembered; ?cheats=1 still turns cheats on regardless.
const CHEATS_KEY = 'vcsky.cheats';
let cheatsEnabled = params.get('cheats') === "1" || configurableMode || (() => {
    try { return localStorage.getItem(CHEATS_KEY) === '1'; } catch { return false; }
})();
let maxFPS = parseInt(params.get('max_fps')) || 0;

// iPads report a Mac user agent by default; no Mac has a touch screen.
const isIPad = /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
const isMobile = isIPad || /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
let isTouch = isMobile && window.matchMedia('(pointer: coarse)').matches;

document.body.dataset.isTouch = isTouch ? 1 : 0;

// The engine asks for pointer lock once it is fullscreen. On touch that freezes
// every pointer at 0,0, so drags measure zero and the sticks/menu swipes die.
if (isTouch) {
    Element.prototype.requestPointerLock = () => {};
}

const textDecoder = new TextDecoder();
let haveOriginalGame = true;

async function resumeAudioContexts() {
    const contexts = [];

    const moduleAudioContext = globalThis.Module?.SDL2?.audioContext;
    if (moduleAudioContext) {
        contexts.push(moduleAudioContext);
    }

    const openAlContext = globalThis.AL?.currentCtx?.audioCtx;
    if (openAlContext) {
        contexts.push(openAlContext);
    }

    for (const context of contexts) {
        if (context?.state === "suspended") {
            try {
                await context.resume();
            } catch (error) {
                console.warn("Audio resume failed:", error);
            }
        }
    }
}
// The game data is English-only; the UI language (src/i18n) does not change it.
data_content = `${replaceBR}vc-sky-en-v6.data`;
const data_index = `${replaceBR}vc-sky-en-v6.json`;
wasm_content = 'engine/vc-sky-en-v6.wasm';

async function loadData() {
    // Package index, written by the importer.
    const indexResponse = await fetch(data_index, { cache: 'no-store' });
    if (!indexResponse.ok) {
        throw new Error(`Failed to load data index: ${indexResponse.status} ${indexResponse.url}`);
    }
    window.DATA_PACKAGE = await indexResponse.json();
    const dataSize = window.DATA_PACKAGE.remote_package_size;

    const response = await fetch(data_content, { cache: 'no-store' });
    if (!response.ok) {
        throw new Error(`Failed to load data package: ${response.status} ${response.url}`);
    }

    const reader = response.body.getReader();
    let receivedLength = 0;
    let chunks = [];
    while (true) {
        const { done, value } = await reader.read();
        if (done) {
            break;
        }
        chunks.push(value);
        receivedLength += value.length;
        if (typeof setStatus === "function") {
            setStatus(`Downloading...(${receivedLength}/${dataSize})`);
        }
    }
    let buffer = new Uint8Array(receivedLength);
    let position = 0;
    for (let chunk of chunks) {
        buffer.set(chunk, position);
        position += chunk.length;
    }
    return new Uint8Array(buffer.buffer);
};

// True once the engine's main() has returned to the browser.
let gameRunning = false;
let launchFailed = false;

function showLoadingScreen() {
    document.querySelector('.loader-container').style.display = 'flex';
    loadingScreen.hidden = false;
}

// Puts an error on the loading screen, over the game if it is already showing.
function showLaunchError(message) {
    launchFailed = true;
    window.onbeforeunload = null;
    statusElement.textContent = message;
    progressElement.hidden = true;
    spinnerElement.hidden = true;
    showLoadingScreen();
}

function failLaunch(error) {
    console.error('[launch]', error);
    showLaunchError(t("errors.generic", { message: error?.message || error }));
}

async function startGame(e) {
    e.stopPropagation();
    try {
        await launchGame();
    } catch (error) {
        failLaunch(error);
    }
}

async function launchGame() {
    await window.vcController?.connect();
    await resumeAudioContexts();

    if (isTouch && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen().catch(() => {});
    }

    document.querySelector('.start-container').style.display = 'none';
    document.querySelector('.disclaimer').style.display = 'none';
    document.querySelector('.developed-by').style.display = 'none';

    // Without this the browser may delete the game and saves when space runs
    // low. It can say no; the game works either way.
    navigator.storage.persist?.().catch(() => {});

    document.querySelector('.click-to-play').style.display = 'none';
    showLoadingScreen();

    await window.vcUserData?.prepareLaunch();
    const dataBuffer = await loadData();
    // The loading screen stays until the engine calls mainCalled.
    await loadGame(dataBuffer);
}

function setStatus(text) {
    if (launchFailed) return;
    if (!text) {
        progressElement.hidden = true;
        spinnerElement.hidden = true;
        return;
    }
    const match = text.match(/(.+)\((\d+\.?\d*)\/(\d+)\)/);
    if (match) {
        const [current, total] = match.slice(2, 4).map(Number);
        const percent = (current / total * 100).toFixed(0);
        statusElement.textContent = text.startsWith("Downloading")
            ? t("loader.downloadingPercent", { percent })
            : t("setup.preparing");
        progressElement.value = current;
        progressElement.max = total;
        progressElement.hidden = false;
        spinnerElement.hidden = false;
        const progressBarFill = spinnerElement.querySelector('.progress-bar-fill');
        if (progressBarFill) {
            progressBarFill.style.width = percent + '%';
        }
    } else {
        // The engine's own messages ("Running...") are not translated.
        statusElement.textContent = t("setup.preparing");
    }
};

async function loadGame(data) {
    // Only a fresh ini gets the pad-friendly control method; a saved one keeps the player's choice.
    const useClassicControls = revc_ini === revc_iniDefault && window.vcController?.connected;
    const gameIni = useClassicControls ? revc_ini.replace(/^Method=\d+$/m, 'Method=1') : revc_ini;
    var Module = {
        mainCalled: () => {
            loadingScreen.hidden = true;
            try {
                Module.FS.unlink("/vc-assets/local/revc.ini");
                Module.FS.createDataFile("/vc-assets/local/revc.ini", 0, gameIni, gameIni.length);
            } catch (e) {
                console.error('mainCalled error:', e);
            }
        },
        syncRevcIni: () => {
            try {
                const path = Module.FS.lookupPath("/vc-assets/local/revc.ini");
                if (path && path.node && path.node.contents) {
                    localStorage.setItem('vcsky.revc.ini', textDecoder.decode(path.node.contents));
                }
            } catch (e) {
                console.error('syncRevcIni error:', e);
            }
        },
        preRun: [() => window.vcUserData?.installIntoFS(Module.FS)],
        postRun: [() => { gameRunning = true; }],
        onAbort: failLaunch,
        print: (...args) => console.log(args.join(' ')),
        printErr: (...args) => console.error(args.join(' ')),
        getPreloadedPackage: () => {
            return data.buffer;
        },
        canvas: function () {
            const canvas = document.getElementById('canvas');
            canvas.addEventListener('webglcontextlost', (e) => {
                showLaunchError(t("loader.webglLost"));
                e.preventDefault();
            });
            canvas.addEventListener('pointerdown', () => {
                resumeAudioContexts();
            });
            return canvas;
        }(),
        setStatus,
        totalDependencies: 0,
        monitorRunDependencies: (num) => {
            Module.totalDependencies = Math.max(Module.totalDependencies, num);
            Module.setStatus(`Preparing... (${Module.totalDependencies - num}/${Module.totalDependencies})`);
        },
        hotelMission: () => {
        },
    };
    Module.log = Module.print;
    Module.instantiateWasm = async (
        info,
        receiveInstance,
    ) => {
        let module;
        try {
            const response = await fetch(wasm_content);
            if (!response.ok) throw new Error(`${response.status} ${response.url}`);
            module = await WebAssembly.instantiate(await response.arrayBuffer(), info);
        } catch (error) {
            failLaunch(error);
            return;
        }
        return receiveInstance(module.instance, module);
    };
    window.onerror = (message) => {
        // Once the game runs, a stray script error must not cover it.
        if (!gameRunning) failLaunch(message);
    };
    Module.arguments = window.location.search
        .slice(1)
        .split('&')
        .filter(Boolean)
        .map(decodeURIComponent);
    window.onbeforeunload = function (event) {
        event.preventDefault();
        return '';
    };

    window.Module = Module;
    const script = document.createElement('script');
    script.async = true;
    script.addEventListener('load', () => {
        resumeAudioContexts();
    });
    script.addEventListener('error', () => {
        showLaunchError(t("errors.scriptLoad", { file: 'index.js' }));
    });
    script.src = 'index.js';
    document.body.appendChild(script);

    document.body.classList.add('gameIsStarted');

    const emulator = new GamepadEmulator();
    window.vcController?.attach(emulator);
    if (!isTouch) return;
    const gamepad = emulator.AddEmulatedGamepad(0, true);
    const gamepadEmulatorConfig = {
        directions: { up: true, down: true, left: true, right: true },
        dragDistance: isTouch ? 85 : 100,
        tapTarget: move,
        lockTargetWhilePressed: true,
        xAxisIndex: 0,
        yAxisIndex: 1,
        swapAxes: false,
        invertX: false,
        invertY: false,
    };
    emulator.AddDisplayJoystickEventListeners(0, [gamepadEmulatorConfig]);
    const gamepadEmulatorConfig1 = {
        directions: { up: true, down: true, left: true, right: true },
        dragDistance: 100,
        tapTarget: look,
        lockTargetWhilePressed: true,
        xAxisIndex: 2,
        yAxisIndex: 3,
        swapAxes: false,
        invertX: false,
        invertY: false,
    };
    emulator.AddDisplayJoystickEventListeners(0, [gamepadEmulatorConfig1]);

    emulator.AddDisplayButtonEventListeners(0, [{
        buttonIndex: 9,
        lockTargetWhilePressed: false,
        tapTarget: document.querySelector('.touch-control.menu'),
    }]);
    // Opening the menu leaves fullscreen so the browser bars are reachable again.
    document.querySelector('.touch-control.menu').addEventListener('pointerdown', () => {
        if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => {});
        }
    });
    // Back in the game after the menu: return to fullscreen.
    new MutationObserver(() => {
        if (isTouch && document.body.dataset.stateMenu === '0' && !document.fullscreenElement) {
            document.documentElement.requestFullscreen?.().catch(() => {});
        }
    }).observe(document.body, { attributes: true, attributeFilter: ['data-state-menu'] });
    emulator.AddDisplayButtonEventListeners(0, [{
        buttonIndex: 3,
        lockTargetWhilePressed: false,
        tapTarget: document.querySelector('.touch-control.car.getIn'),
    }]);
    emulator.AddDisplayButtonEventListeners(0, [{
        buttonIndex: 0,
        lockTargetWhilePressed: false,
        tapTarget: document.querySelector('.touch-control.run'),
    }]);
    emulator.AddDisplayButtonEventListeners(0, [{
        buttonIndex: 1,
        lockTargetWhilePressed: false,
        tapTarget: document.querySelector('.touch-control.fist'),
    }]);
    emulator.AddDisplayButtonEventListeners(0, [{
        buttonIndex: 5,
        lockTargetWhilePressed: false,
        tapTarget: document.querySelector('.touch-control.drift'),
    }]);
    emulator.AddDisplayButtonEventListeners(0, [{
        buttonIndex: 2,
        lockTargetWhilePressed: false,
        tapTarget: document.querySelector('.touch-control.jump'),
    }]);
    emulator.AddDisplayButtonEventListeners(0, [{
        buttonIndex: 4,
        lockTargetWhilePressed: false,
        tapTarget: document.querySelector('.touch-control.mobile'),
    }]);
    emulator.AddDisplayButtonEventListeners(0, [{
        buttonIndex: 11,
        lockTargetWhilePressed: false,
        tapTarget: document.querySelector('.touch-control.job'),
    }]);
    emulator.AddDisplayButtonEventListeners(0, [{
        buttonIndex: 4,
        lockTargetWhilePressed: false,
        tapTarget: document.querySelector('.touch-control.radio'),
    }]);
    emulator.AddDisplayButtonEventListeners(0, [{
        buttonIndex: 7,
        lockTargetWhilePressed: false,
        tapTarget: document.querySelector('.touch-control.weapon'),
    }]);
    emulator.AddDisplayButtonEventListeners(0, [{
        buttonIndex: 8,
        lockTargetWhilePressed: false,
        tapTarget: document.querySelector('.touch-control.camera'),
    }]);
    emulator.AddDisplayButtonEventListeners(0, [{
        buttonIndex: 10,
        lockTargetWhilePressed: false,
        tapTarget: document.querySelector('.touch-control.horn'),
    }]);
    emulator.AddDisplayButtonEventListeners(0, [{
        buttonIndex: 7,
        buttonIndexes: [1, 7],
        lockTargetWhilePressed: false,
        tapTarget: document.querySelector('.touch-control.fireRight'),
    }]);
    emulator.AddDisplayButtonEventListeners(0, [{
        buttonIndex: 6,
        buttonIndexes: [1, 6],
        lockTargetWhilePressed: false,
        tapTarget: document.querySelector('.touch-control.fireLeft'),
    }]);
}

const enableCheatsCheckbox = document.getElementById('enable-cheats');
if (enableCheatsCheckbox) {
    enableCheatsCheckbox.checked = cheatsEnabled;
    enableCheatsCheckbox.addEventListener('change', (e) => {
        cheatsEnabled = e.target.checked;
        try { localStorage.setItem(CHEATS_KEY, cheatsEnabled ? '1' : '0'); } catch {}
    });
}

const clickToPlay = document.querySelector('.click-to-play');
const clickLink = clickToPlay.querySelector('button');
clickToPlay.addEventListener('click', (e) => {
    if (clickLink.disabled || window.__gtaGameReady !== true) {
        return;
    }
    if (e.target === clickToPlay || e.target === clickLink) {
        startGame(e);
    }
});

// Wires up window.syncfs, which public/modules/fs.js calls into for save-game
// persistence to IndexedDB (see FS.syncfs -> IDBFS.syncfs -> window.syncfs).
// No listeners are registered: local saves work through IDBFS's own sync path;
// nothing here needs to reach outside the browser.
wrapIDBFS(console.log);

const clickToPlayButton = document.getElementById('click-to-play-button');
if (!window.__gtaGameReady) {
    clickToPlayButton.classList.add('disabled');
    clickToPlayButton.disabled = true;
}

const revc_iniDefault = `
[VideoMode]
Width=800
Height=600
Depth=32
Subsystem=0
Windowed=0
[Controller]
HeadBob1stPerson=0
HorizantalMouseSens=0.002500
InvertMouseVertically=1
DisableMouseSteering=1
Vibration=0
Method=${isTouch ? '1' : '0'}
InvertPad=0
JoystickName=
PadButtonsInited=0
[Audio]
SfxVolume=36
MusicVolume=37
MP3BoostVolume=0
Radio=0
SpeakerType=0
Provider=0
DynamicAcoustics=1
[Display]
Brightness=256
DrawDistance=1.800000
Subtitles=0
ShowHud=1
RadarMode=0
ShowLegends=0
PedDensity=1.200000
CarDensity=1.200000
CutsceneBorders=1
FreeCam=0
[Graphics]
AspectRatio=0
VSync=1
Trails=1
FrameLimiter=0
MultiSampling=0
IslandLoading=0
PS2AlphaTest=1
ColourFilter=2
MotionBlur=0
VehiclePipeline=0
NeoRimLight=0
NeoLightMaps=0
NeoRoadGloss=0
[General]
SkinFile=$$""
Language=0
DrawVersionText=0
NoMovies=0
[CustomPipesValues]
PostFXIntensity=1.000000
NeoVehicleShininess=1.000000
NeoVehicleSpecularity=1.000000
RimlightMult=1.000000
LightmapMult=1.000000
GlossMult=1.000000
[Rendering]
BackfaceCulling=1
NewRenderer=1
[Draw]
ProperScaling=1
FixRadar=1
FixSprites=1
[Bindings]
PED_FIREWEAPON=mouse:LEFT,2ndKbd:PAD5
PED_CYCLE_WEAPON_RIGHT=2ndKbd:PADENTER,mouse:WHLDOWN,kbd:E
PED_CYCLE_WEAPON_LEFT=kbd:PADDEL,mouse:WHLUP,2ndKbd:Q
GO_FORWARD=kbd:UP,2ndKbd:W
GO_BACK=kbd:DOWN,2ndKbd:S
GO_LEFT=2ndKbd:A,kbd:LEFT
GO_RIGHT=kbd:RIGHT,2ndKbd:D
PED_SNIPER_ZOOM_IN=kbd:PGUP,2ndKbd:Z,mouse:WHLUP
PED_SNIPER_ZOOM_OUT=kbd:PGDN,2ndKbd:X,mouse:WHLDOWN
VEHICLE_ENTER_EXIT=kbd:ENTER,2ndKbd:F
CAMERA_CHANGE_VIEW_ALL_SITUATIONS=kbd:HOME,2ndKbd:V
PED_JUMPING=kbd:RCTRL,2ndKbd:SPC
PED_SPRINT=2ndKbd:LSHIFT,kbd:RSHIFT
PED_LOOKBEHIND=2ndKbd:CAPSLK,mouse:MIDDLE,kbd:PADINS
PED_DUCK=kbd:C
PED_ANSWER_PHONE=kbd:TAB
VEHICLE_FIREWEAPON=kbd:PADINS,2ndKbd:LCTRL,mouse:LEFT
VEHICLE_ACCELERATE=2ndKbd:W
VEHICLE_BRAKE=2ndKbd:S
VEHICLE_CHANGE_RADIO_STATION=kbd:INS,2ndKbd:R
VEHICLE_HORN=2ndKbd:LSHIFT,kbd:RSHIFT
TOGGLE_SUBMISSIONS=kbd:PLUS,2ndKbd:CAPSLK
VEHICLE_HANDBRAKE=kbd:RCTRL,2ndKbd:SPC,mouse:RIGHT
PED_1RST_PERSON_LOOK_LEFT=kbd:PADLEFT
PED_1RST_PERSON_LOOK_RIGHT=kbd:PADHOME
VEHICLE_LOOKLEFT=kbd:PADEND,2ndKbd:Q
VEHICLE_LOOKRIGHT=kbd:PADDOWN,2ndKbd:E
VEHICLE_LOOKBEHIND=mouse:MIDDLE
VEHICLE_TURRETLEFT=kbd:PADLEFT
VEHICLE_TURRETRIGHT=kbd:PAD5
VEHICLE_TURRETUP=kbd:PADPGUP,2ndKbd:UP
VEHICLE_TURRETDOWN=kbd:PADRIGHT,2ndKbd:DOWN
PED_CYCLE_TARGET_LEFT=kbd:[,2ndKbd:PADEND
PED_CYCLE_TARGET_RIGHT=2ndKbd:],kbd:PADDOWN
PED_CENTER_CAMERA_BEHIND_PLAYER=kbd:#
PED_LOCK_TARGET=kbd:DEL,mouse:RIGHT,2ndKbd:PADRIGHT
NETWORK_TALK=kbd:T
PED_1RST_PERSON_LOOK_UP=kbd:PADPGUP
PED_1RST_PERSON_LOOK_DOWN=kbd:PADUP
_CONTROLLERACTION_36=
TOGGLE_DPAD=
SWITCH_DEBUG_CAM_ON=
TAKE_SCREEN_SHOT=
SHOW_MOUSE_POINTER_TOGGLE=
UNKNOWN_ACTION=

`;

const revc_ini = (() => {
    const cached = localStorage.getItem('vcsky.revc.ini');
    if (cached) {
        return cached;
    }
    return revc_iniDefault;
})();

// Configurable mode UI
if (configurableMode) {
    const configPanel = document.getElementById('config-panel');
    const configCheats = document.getElementById('config-cheats');
    const configFullscreen = document.getElementById('config-fullscreen');
    const configMaxFps = document.getElementById('config-max-fps');
    
    if (configPanel && configCheats && configFullscreen && configMaxFps) {
        // Show config panel
        configPanel.style.display = 'block';
        
        // Set initial values from URL params
        configCheats.checked = cheatsEnabled;
        configFullscreen.checked = autoFullScreen;
        configMaxFps.value = maxFPS;
        
        // Update settings when changed
        configCheats.addEventListener('change', (e) => {
            cheatsEnabled = e.target.checked;
        });
        
        configFullscreen.addEventListener('change', (e) => {
            autoFullScreen = e.target.checked;
        });
        
        configMaxFps.addEventListener('input', (e) => {
            maxFPS = parseInt(e.target.value) || 0;
        });
    }
}
