import { render, fireEvent } from '@solidjs/testing-library';
import {
  captureArtifact,
  expectNoDiagnostics,
  expectRerunBudget,
} from '@solidjs/diagnostics';
import { flush } from 'solid-js';
import { describe, expect, test } from 'vitest';
import '@testing-library/jest-dom/vitest';

import Counter from './Counter';

describe('<Counter />', () => {
  test('it increments on click', () => {
    const { getAllByRole } = render(() => <Counter />);
    const buttons = getAllByRole('button');
    expect(buttons).toHaveLength(2);
    expect(buttons[0]).toHaveTextContent('Clicks: 0');
    fireEvent.click(buttons[0]);
    // Solid batches DOM updates; flush() applies them synchronously.
    flush();
    expect(buttons[0]).toHaveTextContent('Clicks: 1');
    expect(buttons[1]).toHaveTextContent('Clicks: 1');
  });

  test('a click re-runs only the button text bindings and trips no diagnostic', async () => {
    // captureArtifact opens Solid's dev-mode channels around the scenario —
    // diagnostics (coded reactive anti-patterns) and attribution (which
    // scopes re-ran, and why) — and folds what they saw into one artifact.
    const { artifact } = await captureArtifact(
      () => {
        const { getAllByRole } = render(() => <Counter />);
        const buttons = getAllByRole('button');
        fireEvent.click(buttons[0]);
        flush();
        expect(buttons[0]).toHaveTextContent('Clicks: 1');
      },
      { scenario: 'counter-click' },
    );
    // Correctness gate: nothing fired. Each code maps to its repair in
    // node_modules/solid-js/skills/reactivity-diagnostics/SKILL.md.
    expectNoDiagnostics(artifact);
    // Granularity gate: one click re-runs only the two button text bindings
    // and nothing else.
    expectRerunBudget(artifact, 2);
  });
});
