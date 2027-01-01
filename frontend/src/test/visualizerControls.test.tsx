import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { readSceneColors } from '../components/visualizer/sceneColors';
import { VisualizerControls } from '../components/visualizer/VisualizerControls';

const show = (over: Partial<Parameters<typeof VisualizerControls>[0]> = {}) =>
  render(
    <VisualizerControls
      colors={readSceneColors()}
      stored={false}
      showAmbiguousPaths={false}
      setShowAmbiguousPaths={vi.fn()}
      showAmbiguousNodes={false}
      setShowAmbiguousNodes={vi.fn()}
      useAdvertPathHints={false}
      setUseAdvertPathHints={vi.fn()}
      collapseLikelyKnownSiblingRepeaters={false}
      setCollapseLikelyKnownSiblingRepeaters={vi.fn()}
      splitAmbiguousByTraffic={false}
      setSplitAmbiguousByTraffic={vi.fn()}
      observationWindowSec={5}
      setObservationWindowSec={vi.fn()}
      pruneStaleNodes
      setPruneStaleNodes={vi.fn()}
      pruneStaleMinutes={10}
      setPruneStaleMinutes={vi.fn()}
      threeD
      rings={false}
      onArrangeAgain={vi.fn()}
      reducedMotion={false}
      letEmDrift
      setLetEmDrift={vi.fn()}
      autoOrbit
      setAutoOrbit={vi.fn()}
      steadyNames={false}
      setSteadyNames={vi.fn()}
      chargeStrength={-100}
      setChargeStrength={vi.fn()}
      particleSpeedMultiplier={1}
      setParticleSpeedMultiplier={vi.fn()}
      nodeCount={0}
      linkCount={0}
      onExpandContract={vi.fn()}
      {...over}
    />
  );

describe('VisualizerControls', () => {
  it('allows clearing numeric inputs while editing', () => {
    show();
    const observationInput = screen.getByLabelText('Ack/echo listen window:') as HTMLInputElement;
    const pruneInput = screen.getByLabelText('Window:') as HTMLInputElement;

    fireEvent.change(observationInput, { target: { value: '' } });
    fireEvent.change(pruneInput, { target: { value: '' } });

    expect(observationInput.value).toBe('');
    expect(pruneInput.value).toBe('');
  });

  it('keeps drift, orbit and the stretch under Advanced', () => {
    show();
    const advanced = within(screen.getByText('Advanced').closest('details')!);
    expect(advanced.getByLabelText("Let 'em drift")).toBeChecked();
    expect(advanced.getByLabelText('Orbit the mesh')).toBeChecked();
    expect(advanced.getByRole('button', { name: 'Oooh Big Stretch!', hidden: true })).toBeEnabled();
  });

  it('shows them as off, and says why, when the device asks for less motion', () => {
    show({ reducedMotion: true });
    expect(screen.getByLabelText("Let 'em drift")).not.toBeChecked();
    expect(screen.getByLabelText("Let 'em drift")).toBeDisabled();
    expect(screen.getByLabelText('Orbit the mesh')).not.toBeChecked();
    expect(screen.getByText('Oooh Big Stretch!')).toBeDisabled();
    expect(screen.getByText(/asks for less motion/)).toBeInTheDocument();
  });

  it('has nothing about the moving layout with the rings, and arranges them again', () => {
    const onArrangeAgain = vi.fn();
    show({ threeD: false, rings: true, onArrangeAgain });
    expect(screen.queryByLabelText(/Repulsion/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Let 'em drift")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Arrange again'));
    expect(onArrangeAgain).toHaveBeenCalled();
  });

  it('keeps every name in place on request, where the layout moves', () => {
    const setSteadyNames = vi.fn();
    const { unmount } = show({ setSteadyNames });
    fireEvent.click(screen.getByLabelText('Keep every name in place'));
    expect(setSteadyNames).toHaveBeenCalledWith(true);
    unmount();
    show({ threeD: false, rings: true });
    expect(screen.queryByLabelText('Keep every name in place')).not.toBeInTheDocument();
  });

  it('has nothing to orbit when the graph is flat', () => {
    show({ threeD: false });
    expect(screen.getByLabelText('Orbit the mesh')).toBeDisabled();
  });
});
