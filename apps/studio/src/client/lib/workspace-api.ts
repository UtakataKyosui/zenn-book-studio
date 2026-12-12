import { createContext, useContext } from "react";
import { api } from "./api";

export const WorkspaceApi = createContext(api);

export function useWorkspaceApi() {
  return useContext(WorkspaceApi);
}
