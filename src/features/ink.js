/**
 * src/features/ink.js
 * Canvas de anotação (caneta, borracha e formas geométricas: linha, retângulo, círculo, seta).
 */
export function createInkFeature({ state }) {
    return {
        active: false,
        color: '#ff0000',
        tool: 'pen',
        isDrawing: false,
        ctx: null,
        lastX: 0,
        lastY: 0,
        startX: 0,
        startY: 0,
        snapshot: null,
        setup() {
            const canvas = document.getElementById('ink-canvas');
            if (!canvas) return;
            if (!this.ctx) {
                this.ctx = canvas.getContext('2d');
                this.resize();
                window.addEventListener('resize', () => this.resize());

                canvas.onmousedown = (e) => this.start(e);
                canvas.onmousemove = (e) => this.draw(e);
                canvas.onmouseup = (e) => this.stop(e);
                canvas.onmouseout = () => this.stop();

                canvas.ontouchstart = (e) => { e.preventDefault(); this.start(e.touches[0]); };
                canvas.ontouchmove = (e) => { e.preventDefault(); this.draw(e.touches[0]); };
                canvas.ontouchend = (e) => this.stop(e);
            }
            this.toggle();
        },
        resize() {
            const canvas = document.getElementById('ink-canvas');
            if (!canvas) return;
            let tempCanvas = null;
            if (canvas.width > 0 && canvas.height > 0) {
                tempCanvas = document.createElement('canvas');
                tempCanvas.width = canvas.width;
                tempCanvas.height = canvas.height;
                const tCtx = tempCanvas.getContext('2d');
                tCtx.drawImage(canvas, 0, 0);
            }
            canvas.width = window.innerWidth;
            canvas.height = window.innerHeight;
            if (tempCanvas && this.ctx) {
                this.ctx.drawImage(tempCanvas, 0, 0);
                this.setColor(this.color);
            }
        },
        toggle() {
            this.active = !this.active;
            const canvas = document.getElementById('ink-canvas');
            const toolbar = document.getElementById('ink-toolbar');
            if (canvas) canvas.classList.toggle('active', this.active);
            if (toolbar) toolbar.classList.toggle('visible', this.active);
            const btn = document.getElementById('btn-ink');
            if (btn) btn.classList.toggle('active', this.active);

            if (this.active) {
                this.setColor(this.color);
                this.setTool('pen');
            } else {
                const shapesMenu = document.getElementById('ink-shapes-menu');
                if (shapesMenu) shapesMenu.classList.remove('open');
            }
        },
        toggleShapesMenu() {
            const menu = document.getElementById('ink-shapes-menu');
            if (menu) menu.classList.toggle('open');
        },
        setTool(tool) {
            this.tool = tool;
            const shapesMenu = document.getElementById('ink-shapes-menu');
            if (shapesMenu) shapesMenu.classList.remove('open');

            document.querySelectorAll('.ink-tool-btn, .ink-shape-btn').forEach((btn) => btn.classList.remove('active'));
            const eraserBtn = document.getElementById('ink-eraser');
            if (eraserBtn) eraserBtn.classList.remove('active');

            if (tool === 'pen') {
                const penBtn = document.getElementById('ink-tool-pen');
                if (penBtn) penBtn.classList.add('active');
            } else if (tool !== 'eraser') {
                const shapesBtn = document.getElementById('ink-tool-shapes');
                if (shapesBtn) shapesBtn.classList.add('active');
                const sBtn = document.getElementById(`shape-${tool}`);
                if (sBtn) sBtn.classList.add('active');
            }

            if (tool === 'eraser') {
                this.ctx.globalCompositeOperation = 'destination-out';
                this.ctx.lineWidth = 30;
                if (eraserBtn) eraserBtn.classList.add('active');
            } else {
                this.ctx.globalCompositeOperation = 'source-over';
                this.ctx.lineWidth = 4;
                this.ctx.strokeStyle = this.color;
                this.ctx.lineCap = 'round';
                this.ctx.lineJoin = 'round';
            }
        },
        start(e) {
            if (!e || !Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return;
            this.isDrawing = true;
            this.lastX = e.clientX;
            this.lastY = e.clientY;
            this.startX = e.clientX;
            this.startY = e.clientY;

            if (this.tool !== 'pen' && this.tool !== 'eraser') {
                this.snapshot = this.ctx.getImageData(0, 0, this.ctx.canvas.width, this.ctx.canvas.height);
            }
        },
        draw(e) {
            if (!this.isDrawing) return;
            if (!e || !Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return;
            const x = e.clientX;
            const y = e.clientY;

            if (this.tool === 'pen' || this.tool === 'eraser') {
                this.ctx.beginPath();
                this.ctx.moveTo(this.lastX, this.lastY);
                this.ctx.lineTo(x, y);
                this.ctx.stroke();

                if (state.channel) {
                    state.channel.postMessage({
                        type: 'ink_stroke',
                        from: { x: this.lastX, y: this.lastY },
                        to: { x, y },
                        color: this.ctx.strokeStyle,
                        width: this.ctx.lineWidth,
                        op: this.ctx.globalCompositeOperation
                    });
                }
                this.lastX = x;
                this.lastY = y;
            } else if (this.snapshot) {
                this.ctx.putImageData(this.snapshot, 0, 0);
                this.drawShape(this.tool, this.startX, this.startY, x, y);
            }
        },
        stop(e) {
            if (!this.isDrawing) return;
            this.isDrawing = false;
            if (this.tool !== 'pen' && this.tool !== 'eraser') {
                const x = (e && typeof e.clientX === 'number' && Number.isFinite(e.clientX)) ? e.clientX : this.lastX;
                const y = (e && typeof e.clientY === 'number' && Number.isFinite(e.clientY)) ? e.clientY : this.lastY;
                if (this.snapshot) {
                    this.ctx.putImageData(this.snapshot, 0, 0);
                    this.drawShape(this.tool, this.startX, this.startY, x, y);
                    this.snapshot = null;
                }

                if (state.channel) {
                    state.channel.postMessage({
                        type: 'ink_shape',
                        tool: this.tool,
                        from: { x: this.startX, y: this.startY },
                        to: { x, y },
                        color: this.ctx.strokeStyle,
                        width: this.ctx.lineWidth
                    });
                }
            }
        },
        drawShape(tool, x1, y1, x2, y2) {
            if (!Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2)) return;
            this.ctx.beginPath();
            if (tool === 'line') {
                this.ctx.moveTo(x1, y1);
                this.ctx.lineTo(x2, y2);
                this.ctx.stroke();
            } else if (tool === 'rect') {
                this.ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
            } else if (tool === 'circle') {
                const rx = Math.abs(x2 - x1) / 2;
                const ry = Math.abs(y2 - y1) / 2;
                const cx = Math.min(x1, x2) + rx;
                const cy = Math.min(y1, y2) + ry;
                this.ctx.ellipse(cx, cy, Math.max(rx, 1), Math.max(ry, 1), 0, 0, Math.PI * 2);
                this.ctx.stroke();
            } else if (tool === 'arrow') {
                const headlen = 16;
                const angle = Math.atan2(y2 - y1, x2 - x1);
                this.ctx.moveTo(x1, y1);
                this.ctx.lineTo(x2, y2);
                this.ctx.stroke();
                this.ctx.beginPath();
                this.ctx.moveTo(x2, y2);
                this.ctx.lineTo(x2 - headlen * Math.cos(angle - Math.PI / 6), y2 - headlen * Math.sin(angle - Math.PI / 6));
                this.ctx.moveTo(x2, y2);
                this.ctx.lineTo(x2 - headlen * Math.cos(angle + Math.PI / 6), y2 - headlen * Math.sin(angle + Math.PI / 6));
                this.ctx.stroke();
            }
        },
        setColor(c) {
            this.color = c;
            this.ctx.strokeStyle = c;
            if (this.tool === 'eraser') this.setTool('pen');
            this.ctx.lineWidth = 4;
            this.ctx.globalCompositeOperation = 'source-over';
            this.ctx.lineCap = 'round';
            this.ctx.lineJoin = 'round';

            document.querySelectorAll('.ink-color').forEach((el) => el.classList.remove('active'));
            const btn = document.getElementById(`ink-col-${c.replace('#', '')}`);
            if (btn) btn.classList.add('active');
        },
        setEraser() {
            this.setTool('eraser');
        },
        clear() {
            this.ctx.clearRect(0, 0, this.ctx.canvas.width, this.ctx.canvas.height);
            if (state.channel) state.channel.postMessage({ type: 'ink_clear' });
        }
    };
}
