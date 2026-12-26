import { useCallback, useEffect, useState } from 'react';
import { cx } from '../lib/util';
import { playTone } from '../os/AudioBus';
import { useOS } from '../os/store';
import { AppRoot } from './shared';

type Op = '+' | '−' | '×' | '÷';

function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return 'Error';
  if (n === 0) return '0';
  const abs = Math.abs(n);
  if (abs >= 1e12 || (abs > 0 && abs < 1e-9)) {
    return n.toExponential(5).replace(/\.?0+e/, 'e').replace('e+', 'e');
  }
  const rounded = parseFloat(n.toPrecision(10));
  const s = String(rounded);
  if (s.includes('e')) return rounded.toExponential(5).replace('e+', 'e');
  return s;
}

function compute(a: number, b: number, op: Op): number {
  switch (op) {
    case '+':
      return a + b;
    case '−':
      return a - b;
    case '×':
      return a * b;
    case '÷':
      return b === 0 ? NaN : a / b;
  }
}

function clickFeedback(digit: boolean) {
  const s = useOS.getState();
  if (s.settings.silent) return;
  if (digit) playTone('key', s.settings.volume * 0.6);
}

export default function Calculator() {
  const [display, setDisplay] = useState('0');
  const [acc, setAcc] = useState<number | null>(null);
  const [op, setOp] = useState<Op | null>(null);
  const [fresh, setFresh] = useState(true);
  const [expr, setExpr] = useState('');

  const clearAll = useCallback(() => {
    setDisplay('0');
    setAcc(null);
    setOp(null);
    setFresh(true);
    setExpr('');
  }, []);

  const inputDigit = useCallback(
    (d: string) => {
      clickFeedback(true);
      if (display === 'Error') {
        setDisplay(d === '.' ? '0.' : d);
        setFresh(false);
        setExpr('');
        return;
      }
      if (fresh) {
        setDisplay(d === '.' ? '0.' : d);
        setFresh(false);
        return;
      }
      if (d === '.') {
        if (!display.includes('.')) setDisplay(display + '.');
        return;
      }
      const digits = display.replace(/[-.]/g, '').length;
      if (digits >= 9) return;
      setDisplay(display === '0' ? d : display + d);
    },
    [display, fresh],
  );

  const toggleSign = useCallback(() => {
    clickFeedback(false);
    if (display === 'Error' || display === '0') return;
    setDisplay(display.startsWith('-') ? display.slice(1) : '-' + display);
  }, [display]);

  const percent = useCallback(() => {
    clickFeedback(false);
    if (display === 'Error') return;
    const value = parseFloat(display) / 100;
    setDisplay(formatNumber(value));
    setFresh(true);
  }, [display]);

  const chooseOp = useCallback(
    (next: Op) => {
      clickFeedback(false);
      if (display === 'Error') return;
      const value = parseFloat(display);
      if (acc !== null && op && !fresh) {
        const result = compute(acc, value, op);
        const text = formatNumber(result);
        setDisplay(text);
        setAcc(Number.isFinite(result) ? result : null);
        setExpr(`${text} ${next}`);
      } else {
        const base = acc !== null && fresh ? acc : value;
        setAcc(base);
        setExpr(`${formatNumber(base)} ${next}`);
      }
      setOp(next);
      setFresh(true);
    },
    [acc, display, fresh, op],
  );

  const equals = useCallback(() => {
    clickFeedback(false);
    if (display === 'Error') return;
    if (acc === null || !op) return;
    const value = parseFloat(display);
    const result = compute(acc, value, op);
    const text = formatNumber(result);
    setExpr(`${formatNumber(acc)} ${op} ${formatNumber(value)} =`);
    setDisplay(text);
    setAcc(null);
    setOp(null);
    setFresh(true);
  }, [acc, display, op]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (/^[0-9]$/.test(e.key)) inputDigit(e.key);
      else if (e.key === '.' || e.key === ',') inputDigit('.');
      else if (e.key === '+') chooseOp('+');
      else if (e.key === '-') chooseOp('−');
      else if (e.key === '*') chooseOp('×');
      else if (e.key === '/') {
        e.preventDefault();
        chooseOp('÷');
      } else if (e.key === 'Enter' || e.key === '=') equals();
      else if (e.key === 'Escape') clearAll();
      else if (e.key === 'Backspace') {
        setDisplay((d) => (d === 'Error' || fresh ? d : d.length <= 1 || (d.length === 2 && d.startsWith('-')) ? '0' : d.slice(0, -1)));
      } else if (e.key === '%') percent();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [chooseOp, clearAll, equals, inputDigit, percent, fresh]);

  const isError = display === 'Error';
  const fontSize = display.length > 9 ? 44 : display.length > 7 ? 56 : 74;
  const acLabel = fresh && acc === null && !expr ? 'AC' : 'C';
  const clearPress = () => {
    clickFeedback(false);
    if (acLabel === 'C' && display !== '0') {
      setDisplay('0');
      setFresh(true);
    } else {
      clearAll();
    }
  };

  const Key = ({ label, tone, wide, active, onPress, aria }: { label: string; tone: 'num' | 'fn' | 'op'; wide?: boolean; active?: boolean; onPress: () => void; aria?: string }) => (
    <button type="button" className={cx('calc-key', `calc-${tone}`, wide && 'calc-zero', active && 'calc-active')} onClick={onPress} aria-label={aria || label}>
      {label}
    </button>
  );

  return (
    <AppRoot bleed style={{ background: '#000', color: '#fff' }}>
      <div className="calc-wrap">
        <div className="calc-display">
          <div className="calc-expr" aria-hidden="true">
            {expr || '\u00a0'}
          </div>
          <div className="calc-value" style={{ fontSize }} data-testid="calc-display" aria-live="polite">
            {display}
          </div>
        </div>
        <div className="calc-grid">
          <Key label={acLabel} tone="fn" onPress={clearPress} aria="Clear" />
          <Key label="+/−" tone="fn" onPress={toggleSign} />
          <Key label="%" tone="fn" onPress={percent} />
          <Key label="÷" tone="op" active={op === '÷' && fresh} onPress={() => chooseOp('÷')} />
          <Key label="7" tone="num" onPress={() => inputDigit('7')} />
          <Key label="8" tone="num" onPress={() => inputDigit('8')} />
          <Key label="9" tone="num" onPress={() => inputDigit('9')} />
          <Key label="×" tone="op" active={op === '×' && fresh} onPress={() => chooseOp('×')} />
          <Key label="4" tone="num" onPress={() => inputDigit('4')} />
          <Key label="5" tone="num" onPress={() => inputDigit('5')} />
          <Key label="6" tone="num" onPress={() => inputDigit('6')} />
          <Key label="−" tone="op" active={op === '−' && fresh} onPress={() => chooseOp('−')} />
          <Key label="1" tone="num" onPress={() => inputDigit('1')} />
          <Key label="2" tone="num" onPress={() => inputDigit('2')} />
          <Key label="3" tone="num" onPress={() => inputDigit('3')} />
          <Key label="+" tone="op" active={op === '+' && fresh} onPress={() => chooseOp('+')} />
          <Key label="0" tone="num" wide onPress={() => inputDigit('0')} />
          <Key label="." tone="num" onPress={() => inputDigit('.')} />
          <Key label="=" tone="op" onPress={equals} />
        </div>
        {isError && <div className="calc-hint">Cannot divide by zero. Press C to continue.</div>}
      </div>
    </AppRoot>
  );
}
