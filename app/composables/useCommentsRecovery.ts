/**
 * The Unsent comments dialog. `open` opens it from anywhere; `docked` is set while a drop's review pill counts what
 * wasn't sent, so the dialog's corner button stays out of the drop's way.
 */
export const useCommentsRecovery = () => ({
  open: useState("comments-recovery-open", () => false),
  docked: useState("comments-recovery-docked", () => false),
})
