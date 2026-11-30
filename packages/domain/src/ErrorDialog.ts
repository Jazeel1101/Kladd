import { appName } from "./AppName";

/**
 * The text of the error dialogs a failed action shows (titled `appName`). The design canvas draws them
 * from here too.
 */
export const captureErrorMessage = (
  tag: "ScreenCapturePermissionDenied" | "ScreenCaptureFailed",
  failed: string,
): string => {
  switch (tag) {
    case "ScreenCapturePermissionDenied":
      return `${appName} needs screen recording permission (System Settings → Privacy & Security).`;
    case "ScreenCaptureFailed":
      return `${appName} could not ${failed}. Try again, or restart ${appName}.`;
  }
};

/** Start session, while one is open or waiting for its log. */
export const sessionAlreadyOpenMessage =
  "A session is already open. End it, or finish its log, first.";
