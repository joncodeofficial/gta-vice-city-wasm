// Loads the engine's scripts in order. They are classic scripts sharing the
// global scope; src/game/launch.js defines the globals they need first.
(function() {
    var base = new URL('modules/', document.currentScript.src).href;
    var modules = [
        'runtime.js',
        'loader.js',
        'fs.js',
        'audio.js',
        'graphics.js',
        'events.js',
        'fetch.js',
        'asm_consts/en.js',
        'main.js'
    ];
    if (cheatsEnabled) modules.push('cheats.js');

    function loadNext(i) {
        if (i >= modules.length) return;
        var s = document.createElement('script');
        s.src = base + modules[i];
        s.onload = function() { loadNext(i + 1); };
        s.onerror = function() { onEngineScriptError(modules[i]); };
        document.body.appendChild(s);
    }
    loadNext(0);
})();
