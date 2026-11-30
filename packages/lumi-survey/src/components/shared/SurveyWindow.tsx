import {
  type ReactNode,
  useCallback,
  useState,
  useSyncExternalStore,
} from "react";

const subscribeToNothing = () => () => {};
const inBrowser = () => true;
const onServer = () => false;

/** Resolve the DOM window before device rules decide whether to show the survey. */
export function SurveyWindow({
  children,
}: {
  children: (surveyWindow: Window) => ReactNode;
}) {
  const isBrowser = useSyncExternalStore(
    subscribeToNothing,
    inBrowser,
    onServer,
  );
  const [surveyWindow, setSurveyWindow] = useState<Window>();
  const resolveWindow = useCallback((anchor: HTMLTemplateElement | null) => {
    if (anchor) {
      setSurveyWindow(anchor.ownerDocument.defaultView ?? window);
    }
  }, []);

  if (!isBrowser) return null;
  return surveyWindow ? (
    children(surveyWindow)
  ) : (
    <template ref={resolveWindow} />
  );
}
