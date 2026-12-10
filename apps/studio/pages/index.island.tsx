// The welcome page for `/` without a session. index.server.ts sends the signed-in user the app.
// No island: the page has only links, so it sends no JavaScript.
import "../src/client/index.css";
import { StudioMark } from "../src/client/components/studio-mark.tsx";
import { Welcome } from "../src/client/components/welcome.tsx";

export default function WelcomePage() {
  return (
    <>
      <div className="session-bar flex items-center gap-3 border-b px-5 py-3 text-sm">
        <StudioMark />
        <span>オンライン原稿スタジオ</span>
      </div>
      <Welcome />
    </>
  );
}
