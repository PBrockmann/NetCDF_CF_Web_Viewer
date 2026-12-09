// Bound asynchronous network checks, including response body consumption.
export async function fetchRemoteText(url, label, timeout = 10000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
        const response = await fetch(url, {signal: controller.signal, cache: 'no-store'});
        if (!response.ok) throw new Error(`${label}: HTTP ${response.status}`);
        return {text: await response.text(), url: response.url};
    } catch (error) {
        if (controller.signal.aborted) {
            throw new Error(`${label}: server unavailable or connection timed out (${timeout / 1000} s).`);
        }
        if (error instanceof TypeError) {
            throw new Error(`${label}: server unreachable, network error or CORS restriction.`);
        }
        throw error;
    } finally {
        clearTimeout(timer);
    }
}

export async function checkOpendap(url, timeout = 10000) {
    const endpoint = new URL(url);
    endpoint.pathname += '.dds';
    endpoint.search = ''; endpoint.hash = '';
    const response = await fetchRemoteText(endpoint, 'OPeNDAP', timeout);
    if (!/^\s*Dataset\s*\{/i.test(response.text)) {
        throw new Error('OPeNDAP: invalid DDS response.');
    }
}

// Resolve a dataset page through its declared THREDDS services.
export async function resolveThreddsUrl(input, log = console.log) {
    const url = new URL(input.trim());
    if (!['https:', 'http:'].includes(url.protocol)) throw Error('HTTP(S) URL required');
    if (!url.pathname.includes('/catalog/')) {
        if (url.pathname.includes('/dodsC/')) {
            url.pathname = url.pathname.replace(/\.html$/, '');
            url.search = ''; url.hash = '';
        }
        return url.href;
    }
    const id = url.searchParams.get('dataset');
    if (!id) throw Error('Missing dataset identifier');
    url.pathname = url.pathname.replace(/\.html$/, '.xml');
    url.search = ''; url.hash = '';
    log('Fetching catalog: ' + url.href);
    const response = await fetchRemoteText(url, 'THREDDS catalog');
    const doc = new DOMParser().parseFromString(response.text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw Error('Invalid catalog XML');
    const all = name => [...doc.getElementsByTagNameNS('*', name)];
    const children = (node, name) => [...node.children].filter(e => e.localName === name);
    const dataset = all('dataset').find(e => e.getAttribute('ID') === id);
    if (!dataset) throw Error('Dataset ID not found in catalog');
    const services = all('service');
    function dap(service) {
        if (/^(opendap|dap2)$/i.test(service.getAttribute('serviceType') || '')) return service;
        for (const child of children(service, 'service')) { const found = dap(child); if (found) return found; }
    }
    function named(name) { return services.filter(s => s.getAttribute('name') === name).map(dap).find(Boolean); }
    function serviceName(node, inheritedOnly = false) {
        if (!inheritedOnly) {
            const direct = node.getAttribute('serviceName') || children(node, 'serviceName')[0]?.textContent.trim();
            if (direct) return direct;
        }
        for (const metadata of children(node, 'metadata')) {
            if (inheritedOnly && metadata.getAttribute('inherited') !== 'true') continue;
            const name = children(metadata, 'serviceName')[0]?.textContent.trim();
            if (name) return name;
        }
    }
    let name = serviceName(dataset);
    for (let parent = dataset.parentElement; !name && parent; parent = parent.parentElement) {
        if (parent.localName === 'dataset') name = serviceName(parent, true);
    }
    const path = dataset.getAttribute('urlPath');
    const candidates = children(dataset, 'access').map(a => [a.getAttribute('serviceName') || name, a.getAttribute('urlPath') || path]);
    candidates.push([name, path]);
    for (const [serviceName, urlPath] of candidates) {
        const service = named(serviceName);
        if (!service || !urlPath) continue;
        const base = service.getAttribute('base') || '';
        const suffix = service.getAttribute('suffix') || '';
        log('Service: ' + service.getAttribute('name') + ' | base: ' + base + ' | urlPath: ' + urlPath);
        return new URL(base.replace(/\/$/, '') + '/' + urlPath.replace(/^\//, '') + suffix, response.url || url.href).href;
    }
    throw Error('No declared OPeNDAP/DAP2 access found');
}
