/* Classic script: show diagnostics even when ES modules cannot run. */
(function () {
    var status = document.getElementById('startup-status');
    var warnings = document.getElementById('startup-warnings');
    var spinner = document.getElementById('startup-spinner');
    var failed = false;
    function fail(message) {
        failed = true;
        spinner.hidden = true;
        status.textContent = message + ' — Try an updated browser or reload the page.';
        document.getElementById('startup-overlay').style.cursor = 'default';
    }
    function check() {
        var missing = [], advice = [];
        if (typeof WebAssembly !== 'object') missing.push('WebAssembly');
        else {
            try { new WebAssembly.Module(new Uint8Array([0,97,115,109,1,0,0,0])); }
            catch (e) { missing.push('WebAssembly execution'); }
        }
        try {
            var gl = document.createElement('canvas').getContext('webgl2');
            if (!gl) missing.push('WebGL 2');
            else { var ext = gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext(); }
        } catch (e) { missing.push('WebGL 2'); }
        if (!window.File || !window.Blob || !Blob.prototype.arrayBuffer || !window.fetch) missing.push('Local file / Fetch APIs');
        if (!window.ResizeObserver) missing.push('ResizeObserver');
        if (!('noModule' in document.createElement('script'))) missing.push('JavaScript modules');
        if (navigator.deviceMemory && navigator.deviceMemory <= 4) advice.push('Limited device memory reported; start with a small netCDF file.');
        if (window.innerWidth < 700 || navigator.maxTouchPoints > 0) advice.push('Small or touch screen: desktop controls may be difficult to use.');
        warnings.textContent = advice.join(' ');
        if (missing.length) fail('Browser compatibility check failed: ' + missing.join(', '));
        return !failed;
    }
    function loadScript(url) {
        return new Promise(function (resolve, reject) {
            var script = document.createElement('script');
            script.src = url;
            script.onload = resolve;
            script.onerror = function () { reject(new Error('Cannot load ' + url)); };
            document.head.appendChild(script);
        });
    }
    window.viewerStartup = { fail: fail, loadScript: loadScript };
    if (!check()) return;
    status.textContent = 'Browser compatibility check passed. Loading application…';
    var app = document.createElement('script');
    app.type = 'module';
    app.src = 'main.js?rev=38.1';
    app.onerror = function () { fail('Cannot load or execute application JavaScript'); };
    document.body.appendChild(app);
})();
