// Compose the existing framebuffer and HTML annotations without resizing VTK.
export function paintLegend(ctx, background, x, y, width, height) {
    if (!background.startsWith('linear-gradient(')) {
        ctx.fillStyle = background;
    } else {
        // The viewer generates RGB stops, optionally with two percentage positions.
        const stops = [...background.matchAll(/rgb\([^)]*\)(?:\s+([\d.eE+-]+)%(?:\s+([\d.eE+-]+)%)?)?/g)];
        if (!stops.length) throw new Error('Unsupported colorbar gradient');
        const gradient = ctx.createLinearGradient(x, y, x + width, y);
        stops.forEach((stop, i) => {
            const color = stop[0].match(/^rgb\([^)]*\)/)[0];
            const position = stop[1] === undefined ? i / Math.max(1, stops.length - 1) : Number(stop[1]) / 100;
            gradient.addColorStop(Math.max(0, Math.min(1, position)), color);
            if (stop[2] !== undefined) gradient.addColorStop(Math.max(0, Math.min(1, Number(stop[2]) / 100)), color);
        });
        ctx.fillStyle = gradient;
    }
    ctx.fillRect(x, y, width, height);
}

// Wrap full metadata, including long unbroken identifiers, without clipping.
export function wrapText(ctx, text, width) {
    const lines = [];
    for (const paragraph of text.split('\n')) {
        let line = '';
        for (const word of paragraph.split(/\s+/)) {
            if (!word) continue;
            const next = line ? line + ' ' + word : word;
            if (ctx.measureText(next).width <= width) { line = next; continue; }
            if (line) lines.push(line);
            line = '';
            for (const char of word) {
                if (line && ctx.measureText(line + char).width > width) {
                    lines.push(line); line = '';
                }
                line += char;
            }
        }
        lines.push(line);
    }
    return lines;
}

export async function saveView({render, filename}) {
    const $ = id => document.getElementById(id);
    const source = $('vtk-canvas');
    const viewport = $('viewport');
    // Capture immediately after rendering, before the WebGL buffer is cleared.
    await render();
    const view = viewport.getBoundingClientRect();
    if (!view.width || !view.height || !source.width || !source.height) throw new Error('Empty viewport');
    const scale = source.width / view.width;
    const output = document.createElement('canvas');
    const margin = 24, gap = 16;
    const width = Math.max(view.width, 240);
    const viewX = margin + (width - view.width) / 2;
    const ctx = output.getContext('2d');
    if (!ctx) throw new Error('Canvas export unavailable');
    // Measure the full text before allocating the final image.
    const blocks = [];
    for (const id of ['title', 'slice-title']) {
        const node = $(id), style = getComputedStyle(node);
        if (!node.textContent) continue;
        const font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        ctx.font = font;
        const lineHeight = Math.max(parseFloat(style.fontSize) * 1.3, parseFloat(style.lineHeight) || 0);
        blocks.push({font, lineHeight, lines: wrapText(ctx, node.textContent, width)});
    }
    const legend = $('legend'), r = legend.getBoundingClientRect(), style = getComputedStyle(legend);
    const legendWidth = Math.min(width, r.width || width);
    const legendHeight = r.height || 14;
    const ticks = [...$('level-ticks').children];
    const range = ['min', 'units', 'max'].map(id => $(id).textContent);
    ctx.font = '13px sans-serif';
    const unitLines = wrapText(ctx, range[1], width);
    const textHeight = blocks.reduce((sum, block) => sum + block.lines.length * block.lineHeight + 4, 0);
    const height = margin * 2 + view.height + gap + textHeight + 12 + legendHeight + (ticks.length ? 18 : 0) + 20 + unitLines.length * 17;
    output.width = Math.ceil((width + 2 * margin) * scale);
    output.height = Math.ceil(height * scale);
    ctx.scale(scale, scale);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, output.width / scale, output.height / scale);
    ctx.save();
    ctx.translate(viewX, margin);
    ctx.fillStyle = getComputedStyle(viewport).backgroundColor;
    ctx.fillRect(0, 0, view.width, view.height);
    ctx.drawImage(source, 0, 0, view.width, view.height);

    // Draw the existing geographic SVG primitives using their computed styles.
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, view.width, view.height); ctx.clip();
    for (const node of $('geographic-overlay').children) {
        const style = getComputedStyle(node);
        const n = name => Number(node.getAttribute(name));
        if (node.localName === 'line') {
            ctx.strokeStyle = style.stroke; ctx.lineWidth = parseFloat(style.strokeWidth);
            ctx.beginPath(); ctx.moveTo(n('x1'), n('y1')); ctx.lineTo(n('x2'), n('y2')); ctx.stroke();
        } else if (node.localName === 'text') {
            ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
            ctx.textAlign = node.getAttribute('text-anchor') === 'middle' ? 'center' : 'left';
            ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round';
            ctx.strokeStyle = style.stroke; ctx.lineWidth = parseFloat(style.strokeWidth);
            ctx.strokeText(node.textContent, n('x'), n('y'));
            ctx.fillStyle = style.fill; ctx.fillText(node.textContent, n('x'), n('y'));
        }
    }
    ctx.restore();

    ctx.restore(); // Return from viewport coordinates to the white page.
    let y = margin + view.height + gap;
    ctx.fillStyle = '#202020';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    for (const block of blocks) {
        ctx.font = block.font;
        for (const line of block.lines) {
            ctx.fillText(line, margin, y + block.lineHeight / 2);
            y += block.lineHeight;
        }
        y += 4;
    }
    y += 12;
    const x = margin + (width - legendWidth) / 2;
    paintLegend(ctx, style.backgroundImage === 'none' ? style.backgroundColor : style.backgroundImage,
        x, y, legendWidth, legendHeight);
    y += legendHeight;
    ctx.fillStyle = '#202020';
    ctx.font = '10px sans-serif'; ctx.textAlign = 'center';
    if (ticks.length) {
        for (const tick of ticks) {
            const fraction = parseFloat(tick.style.left) / 100;
            ctx.fillText(tick.textContent, x + fraction * legendWidth, y + 9);
        }
        y += 18;
    }
    ctx.font = '13px sans-serif';
    ctx.textAlign = 'left'; ctx.fillText(range[0], x, y + 10);
    ctx.textAlign = 'right'; ctx.fillText(range[2], x + legendWidth, y + 10);
    y += 20;
    ctx.textAlign = 'center';
    for (const line of unitLines) {
        ctx.fillText(line, margin + width / 2, y + 8.5);
        y += 17;
    }

    const blob = await new Promise(resolve => output.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('PNG encoding failed');
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url; link.download = filename; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
