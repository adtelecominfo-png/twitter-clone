import { MemoryRouter } from "react-router-dom";
// @ts-expect-error The extracted application's original JavaScript is preserved.
import App from "./_snapshot/App";
import "./_group.css";

export function Runsecrets() {
  return <MemoryRouter><App/></MemoryRouter>;
}
