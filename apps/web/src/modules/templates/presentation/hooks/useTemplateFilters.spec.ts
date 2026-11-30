import { expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { makeTemplate } from "@/test/factories";
import { useTemplateFilters } from "./useTemplateFilters";

const approved = makeTemplate({ id: "t1" });
const paused = makeTemplate({ id: "t2", status: "PAUSED", language: "en" });
const pausedInSpanish = makeTemplate({
  id: "t3",
  status: "PAUSED",
  language: "es",
});

it("a filter that an import took away does not count", () => {
  const { result, rerender } = renderHook(useTemplateFilters, {
    initialProps: [approved, paused, pausedInSpanish],
  });
  act(() =>
    result.current.setFilters({
      ...result.current.filters,
      status: "PAUSED",
      language: "en",
    }),
  );
  expect(result.current.filtered).toEqual([paused]);

  // The other filter still counts.
  rerender([approved, pausedInSpanish]);
  expect(result.current.filters).toMatchObject({
    status: "PAUSED",
    language: "",
  });
  expect(result.current.filtered).toEqual([pausedInSpanish]);

  rerender([approved]);
  expect(result.current.filters.status).toBe("");
  expect(result.current.filtered).toEqual([approved]);
});
