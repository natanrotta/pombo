import { describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, Route, Routes } from "react-router-dom";
import { renderWithProviders } from "@/test/render";
import { PageTransition } from "./PageTransition";

function renderPages() {
  return renderWithProviders(
    <main data-app-scroll="">
      <Routes>
        <Route element={<PageTransition />}>
          <Route path="/a" element={<Link to="/b">to b</Link>} />
          <Route path="/b" element={<p>page b</p>} />
        </Route>
      </Routes>
    </main>,
    { initialEntries: ["/a"] },
  );
}

describe("PageTransition", () => {
  it("brings the scroll root back to the top once the old page has left", async () => {
    renderPages();
    const scrollRoot = screen.getByRole("main");
    scrollRoot.scrollTop = 300;

    await userEvent.click(screen.getByRole("link", { name: "to b" }));
    // The old page is still fading out, where the reader left it.
    expect(screen.getByRole("link", { name: "to b" })).toBeInTheDocument();
    expect(scrollRoot.scrollTop).toBe(300);

    expect(await screen.findByText("page b")).toBeInTheDocument();
    await waitFor(() => expect(scrollRoot.scrollTop).toBe(0));
  });
});
