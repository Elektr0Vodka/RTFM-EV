import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

import { Button } from '../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { useT } from '../i18n';
import { openWinterDialog, partNameKey, winterEngine } from './controller';
import type { PartType, Snowfall, SnowmanPart } from './engine';

/** Where a part from the inventory lands first. */
const SPOT: Record<PartType, [number, number]> = {
  hat: [0, 78],
  nose: [3, 66],
  scarf: [0, 58],
  arm: [11, 46],
  glasses: [0, 71],
  antenna: [6, 80],
};
const TYPES = Object.keys(SPOT) as PartType[];
const MAX_PARTS = 24; // MAX_ITEMS in engine.js
const TURN = 15; // degrees a press
const MOVES: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, 1],
  ArrowDown: [0, -1],
};

interface Drag {
  pointer: number;
  part: SnowmanPart;
  from: number;
  /** Where it would land now; null off the snowman. */
  at: SnowmanPart | null;
  x: number;
  y: number;
  moved: boolean;
}

/** Drag the parts the visitor has found onto a snowman of their own. */
export function SnowmanEditor() {
  const t = useT();
  const [engine, setEngine] = useState<Snowfall | null>(null);

  useEffect(() => {
    let live = true;
    void winterEngine().then((made) => live && setEngine(made));
    return () => {
      live = false;
    };
  }, []);

  return (
    <Dialog open onOpenChange={(open) => !open && openWinterDialog(null)}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{t('winter_editor_title')}</DialogTitle>
          <DialogDescription>{t('winter_editor_hint')}</DialogDescription>
        </DialogHeader>
        {engine && <Workbench engine={engine} />}
      </DialogContent>
    </Dialog>
  );
}

function Workbench({ engine }: { engine: Snowfall }) {
  const t = useT();
  const view = useRef<HTMLCanvasElement>(null);
  const [parts, setParts] = useState<SnowmanPart[]>(() => engine.design());
  const [picked, setPicked] = useState(-1);
  const [drag, setDrag] = useState<Drag | null>(null);
  const found = engine.found();

  useEffect(() => {
    if (!view.current) return;
    const all = drag?.at ? [...parts, drag.at] : parts;
    engine.preview(view.current, all, drag ? drag.at : parts[picked]);
  }, [engine, parts, picked, drag]);

  /** Every change is the snowman's at once, and kept. */
  const keep = (next: SnowmanPart[], pick: number) => {
    engine.setDesign(next);
    setParts(engine.design());
    setPicked(pick);
  };
  const change = (dx: number, up: number, turn = 0) => {
    if (!parts[picked]) return;
    keep(
      parts.map((p, i) => (i === picked ? engine.nudge(p, dx, up, turn) : p)),
      picked
    );
  };
  const remove = () => {
    if (!parts[picked]) return;
    keep(
      parts.filter((_, i) => i !== picked),
      -1
    );
    view.current?.focus();
  };
  const add = (type: PartType, v: number) => {
    if (parts.length >= MAX_PARTS) return;
    const [x, up] = SPOT[type];
    // An arm takes the side with fewer arms.
    const right = parts.filter((p) => p.t === 'arm' && p.dx >= 0).length;
    const left = parts.filter((p) => p.t === 'arm' && p.dx < 0).length;
    const dx = type === 'arm' && left < right ? -x : x;
    keep([...parts, { t: type, v, dx, up }], parts.length);
  };

  const onDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (drag || e.button > 0) return;
    const i = engine.previewPick(e.currentTarget, e.clientX, e.clientY, parts);
    setPicked(-1);
    if (i < 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const part = parts[i];
    setDrag({
      pointer: e.pointerId,
      part,
      from: i,
      at: part,
      x: e.clientX,
      y: e.clientY,
      moved: false,
    });
    setParts(parts.filter((_, n) => n !== i));
  };
  const onMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!drag || e.pointerId !== drag.pointer) return;
    // A click that wobbles picks the part, it does not move it.
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
    const at = engine.previewPlace(e.currentTarget, e.clientX, e.clientY, drag.part);
    setDrag({ ...drag, moved: true, at });
  };
  const onUp = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!drag || e.pointerId !== drag.pointer) return;
    setDrag(null);
    if (e.type === 'pointercancel' || !drag.moved) {
      keep([...parts.slice(0, drag.from), drag.part, ...parts.slice(drag.from)], drag.from);
    } else if (drag.at) keep([...parts, drag.at], parts.length);
    else keep(parts, -1); // let go off the snowman: it is taken off
  };
  const onKey = (e: KeyboardEvent<HTMLCanvasElement>) => {
    if (drag || parts.length === 0 || e.ctrlKey || e.metaKey || e.altKey) return;
    const move = MOVES[e.key];
    if (e.key === 'Enter' || e.key === ' ') setPicked((picked + 1) % parts.length);
    else if (picked < 0) return;
    else if (move) change(move[0] * (e.shiftKey ? 5 : 1), move[1] * (e.shiftKey ? 5 : 1));
    else if (e.key.toLowerCase() === 'r') change(0, 0, e.shiftKey ? -TURN : TURN);
    else if (e.key === 'Delete' || e.key === 'Backspace') remove();
    else return;
    e.preventDefault();
  };

  const at = parts[picked];
  const label = at
    ? t('winter_editor_picked', { part: t(partNameKey(at.t, at.v)), turn: at.rot ?? 0 })
    : t('winter_editor_title');

  return (
    <div className="space-y-3">
      <canvas
        ref={view}
        width={400}
        height={480}
        tabIndex={0}
        role="img"
        aria-label={label}
        className="winter-night mx-auto block h-60 w-50 cursor-grab touch-none select-none rounded-md active:cursor-grabbing"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onKeyDown={onKey}
      />
      <div className="flex flex-wrap justify-center gap-1">
        <Button variant="outline" size="xs" disabled={!at} onClick={() => change(0, 0, -TURN)}>
          {t('winter_editor_left')}
        </Button>
        <Button variant="outline" size="xs" disabled={!at} onClick={() => change(0, 0, TURN)}>
          {t('winter_editor_right')}
        </Button>
        <Button variant="outline" size="xs" disabled={!at} onClick={remove}>
          {t('winter_editor_remove')}
        </Button>
        <Button variant="outline" size="xs" onClick={() => keep(engine.defaultDesign(), -1)}>
          {t('winter_editor_reset')}
        </Button>
      </div>
      {TYPES.map((type) => {
        const kinds = found
          .filter((key) => key.startsWith(`${type}:`))
          .map((key) => Number(key.split(':')[1]))
          .sort((a, b) => a - b);
        if (kinds.length === 0) return null;
        const name = t(`winter_kind_${type}`);
        return (
          <div key={type} role="group" aria-label={name}>
            <p className="text-xs text-muted-foreground">{name}</p>
            <div className="mt-1 flex flex-wrap gap-1">
              {kinds.map((v) => (
                <Button
                  key={v}
                  variant="outline"
                  className="h-auto flex-col gap-1 p-1.5 text-xs font-normal"
                  disabled={parts.length >= MAX_PARTS}
                  onClick={() => add(type, v)}
                >
                  <PartIcon engine={engine} type={type} variant={v} />
                  {t(partNameKey(type, v))}
                </Button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function PartIcon({
  engine,
  type,
  variant,
}: {
  engine: Snowfall;
  type: PartType;
  variant: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) engine.previewPart(ref.current, type, variant);
  }, [engine, type, variant]);
  return (
    <canvas
      ref={ref}
      width={80}
      height={80}
      aria-hidden="true"
      className="winter-night h-10 w-10 rounded-sm"
    />
  );
}
