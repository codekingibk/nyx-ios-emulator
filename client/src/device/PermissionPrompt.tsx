import { AppIcon } from '../render';
import { PERMISSION_LABELS } from '../os/os';
import { useOS } from '../os/store';

export function PermissionPrompt() {
  const prompt = useOS((s) => s.permissionPrompt);
  if (!prompt) return null;
  const info = PERMISSION_LABELS[prompt.permission];
  const deny = () => useOS.getState().resolvePermission(false);
  const allow = () => useOS.getState().resolvePermission(true);
  return (
    <div
      className="perm-overlay"
      data-testid="permission-prompt"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) deny();
      }}
    >
      <div className="perm-alert" role="alertdialog" aria-label={`${prompt.appName} permission request`}>
        <div className="perm-icon">
          <AppIcon id={prompt.appId} size={54} />
        </div>
        <div className="perm-title">
          “{prompt.appName}” Would Like to Access {prompt.permission === 'photos' || prompt.permission === 'contacts' || prompt.permission === 'reminders' || prompt.permission === 'files' ? 'Your' : 'the'} {info.label}
        </div>
        <div className="perm-detail">This will allow {prompt.appName} to {info.detail}.</div>
        <div className="perm-actions">
          <button type="button" className="perm-btn" onClick={deny} data-testid="perm-deny">
            Don’t Allow
          </button>
          <button type="button" className="perm-btn strong" onClick={allow} data-testid="perm-allow">
            Allow
          </button>
        </div>
      </div>
    </div>
  );
}
