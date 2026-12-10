import { useState, useRef, useEffect } from 'react';
import { fmt } from '../utils';
import { IconEye, IconEyeOff, IconLock, IconShield } from './Icons';

interface PinModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (pin: string) => void;
  amount: number;
  recipientName: string;
  error?: string;
  isProcessing?: boolean;
}

export default function PinModal({
  isOpen,
  onClose,
  onSubmit,
  amount,
  recipientName,
  error,
  isProcessing = false
}: PinModalProps) {
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setPin('');
      const timer = setTimeout(() => {
        inputRef.current?.focus();
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [isOpen]);

  useEffect(() => {
    if (error) {
      setPin('');
      inputRef.current?.focus();
    }
  }, [error]);

  if (!isOpen) return null;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && pin.length === 4 && !isProcessing) {
      e.preventDefault();
      onSubmit(pin);
    } else if (e.key === 'Escape') {
      onClose();
    } else if (!/[\d]/.test(e.key) && !['ArrowLeft', 'ArrowRight', 'Delete', 'Backspace', 'Tab'].includes(e.key)) {
      e.preventDefault();
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value.replace(/\D/g, '').slice(0, 4);
    setPin(val);
  };

  const handlePayNow = () => {
    if (pin.length === 4 && !isProcessing) {
      onSubmit(pin);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto animate-fade-in"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-3xl w-full max-w-sm p-6 flex flex-col justify-between shadow-2xl relative my-auto min-h-[440px] max-h-[92vh] overflow-y-auto box-border border border-slate-100"
      >
        <div className="flex flex-col items-center text-center w-full">
          {/* Header icon */}
          <div className="w-14 h-14 bg-gradient-to-tr from-blue-600 to-indigo-600 rounded-2xl flex items-center justify-center mb-3 shrink-0 shadow-md shadow-blue-500/20 text-white">
            <IconLock size={26} />
          </div>

          <h2 className="text-gray-900 font-extrabold text-xl mb-1">Enter PayVerse PIN</h2>
          <p className="text-gray-500 text-xs mb-4 leading-relaxed max-w-xs">
            Authorise payment of <strong className="text-gray-900 font-bold">{fmt(amount)}</strong> to <strong className="text-gray-900 font-bold">{recipientName}</strong>
          </p>

          {/* Inline Error Banner */}
          {error && (
            <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-2xl w-full text-center animate-fade-slide-up">
              <p className="text-red-600 font-bold text-xs flex items-center justify-center gap-1.5">
                <span>⚠️</span>
                <span>{error}</span>
              </p>
            </div>
          )}

          {/* Visual PIN Digits */}
          <div
            onClick={() => inputRef.current?.focus()}
            className="flex gap-3 justify-center mb-3 cursor-pointer"
          >
            {[0, 1, 2, 3].map(i => {
              const isFilled = pin.length > i;
              const isCurrent = pin.length === i;
              return (
                <div
                  key={i}
                  className={`w-14 h-14 rounded-2xl border-2 flex items-center justify-center text-xl font-black transition-all ${
                    error
                      ? 'border-red-400 bg-red-50 text-red-600'
                      : isFilled
                      ? 'border-blue-600 bg-blue-50/70 text-blue-700 scale-105 shadow-sm shadow-blue-100'
                      : isCurrent
                      ? 'border-blue-500 bg-white ring-4 ring-blue-500/10'
                      : 'border-slate-200 bg-slate-50 text-slate-400'
                  }`}
                >
                  {isFilled ? (showPin ? pin[i] : '●') : ''}
                </div>
              );
            })}
          </div>

          {/* Hidden Controlled Input */}
          <input
            ref={inputRef}
            type="password"
            inputMode="numeric"
            maxLength={4}
            value={pin}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            className="opacity-0 absolute h-0 w-0 pointer-events-none"
            autoComplete="one-time-code"
            autoFocus
          />

          {/* Show / Hide PIN Toggle */}
          <div className="flex items-center justify-between w-full px-2 mt-2 mb-4">
            <button
              type="button"
              onClick={() => setShowPin(!showPin)}
              className="text-xs font-semibold text-slate-500 hover:text-slate-800 flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              {showPin ? <IconEyeOff size={16} /> : <IconEye size={16} />}
              <span>{showPin ? 'Hide PIN' : 'Show PIN'}</span>
            </button>
            <span className="text-[11px] font-bold text-slate-400">
              {pin.length}/4 digits
            </span>
          </div>

          {/* PIN Helper / validation */}
          {pin.length > 0 && pin.length < 4 && !error && (
            <p className="text-amber-600 text-xs font-semibold mb-2 animate-fade-slide-up">
              PIN must be exactly 4 digits
            </p>
          )}
        </div>

        {/* Action Buttons */}
        <div className="space-y-3 mt-4">
          <button
            type="button"
            onClick={handlePayNow}
            disabled={pin.length !== 4 || isProcessing}
            className={`w-full py-4 rounded-2xl font-black text-sm transition-all duration-200 flex items-center justify-center gap-2 shadow-lg ${
              pin.length === 4 && !isProcessing
                ? 'bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-700 text-white shadow-blue-500/25 active:scale-98 cursor-pointer hover:shadow-xl hover:shadow-blue-500/30'
                : 'bg-slate-200 text-slate-400 cursor-not-allowed shadow-none'
            }`}
          >
            {isProcessing ? (
              <>
                <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                <span>Authorizing Transfer...</span>
              </>
            ) : (
              <span>Pay Now ({fmt(amount)}) →</span>
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            disabled={isProcessing}
            className="w-full py-2.5 text-xs font-bold text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
          >
            Cancel Transaction
          </button>
        </div>

        {/* Security badge footer */}
        <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-center gap-1.5 text-[11px] text-slate-400 font-semibold">
          <IconShield size={14} className="text-blue-500" />
          <span>RBI Sandbox Compliant • 256-Bit Encrypted</span>
        </div>
      </div>
    </div>
  );
}
