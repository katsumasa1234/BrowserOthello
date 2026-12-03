import useGameStore from '../store/game.js';
import './Toast.css';

// 通知は常に固定レイヤー（position: fixed）で表示する。
// 画面内に流し込むとヘッダーやフォームが押し下げられ、他の画面のレイアウトがずれるため。
export default function Toast() {
  const notification = useGameStore((s) => s.notification);
  const clearNotification = useGameStore((s) => s.clearNotification);

  if (!notification) return null;

  const message = typeof notification === 'string' ? notification : notification.message;
  const kind = (typeof notification === 'object' && notification.kind) || 'info';

  return (
    <div className="toast-layer" role="status" aria-live="polite">
      <div className={`toast toast-${kind}`}>
        {kind === 'pass' && <span className="toast-icon" aria-hidden="true">パス</span>}
        <span className="toast-text">{message}</span>
        <button className="toast-close" onClick={clearNotification} aria-label="通知を閉じる">
          &times;
        </button>
      </div>
    </div>
  );
}
