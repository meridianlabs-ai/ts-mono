import { useApi } from "../state/store";

/** True against a static bundle. Read it at render time: the api it comes
 *  from is created in main.tsx, after every module has evaluated. */
export const useStaticBundle = (): boolean => useApi().readOnly;
