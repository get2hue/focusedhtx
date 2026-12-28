import { fireEvent, render } from "@testing-library/react";
import { expect, it } from "vitest";
import { LevelRings } from "@/components/trio/LevelRings";

it("puts the existing plan instruction on the folded line", () => {
  const view = render(<LevelRings setup={{ source: "Potter · 30m · Test", direction: "Calls", entry: 100, stop: 99, target: 104, price: 102, targetReached: false }} session="2026-12-18" />);
  expect(view.getByTestId("setup-instruction")).toHaveTextContent("Extended from entry · avoid chasing");
  view.unmount();
});

it("starts folded, lets the reader open and fold the rings, and starts folded on a new visit", () => {
  const view = render(<LevelRings setup={null} session="2026-12-18" />);
  expect(view.getByRole("button", { name: "Expand setup rings" })).toHaveAttribute("aria-expanded", "false");
  expect(view.queryAllByRole("meter")).toHaveLength(0);
  fireEvent.click(view.getByRole("button", { name: "Expand setup rings" }));
  expect(view.getAllByRole("meter")).toHaveLength(3);
  fireEvent.click(view.getByRole("button", { name: "Fold setup rings" }));
  expect(view.queryAllByRole("meter")).toHaveLength(0);
  view.unmount();
  const again = render(<LevelRings setup={null} session="2026-12-18" />);
  expect(again.getByRole("button", { name: "Expand setup rings" })).toHaveAttribute("aria-expanded", "false");
  again.unmount();
});