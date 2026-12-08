import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Domain } from '../../utils/export/format';
import { DomainPicker } from './DomainPicker';

const options = [
    { domain: 'presets' as Domain, count: 3 },
    { domain: 'tags' as Domain, count: 1 },
];

const open = (initial: Domain[], onConfirm = vi.fn()) =>
    render(
        <DomainPicker
            title='Export'
            options={options}
            initial={initial}
            confirmLabel='OK'
            onConfirm={onConfirm}
            onClose={vi.fn()}
        />,
    );

const state = (name: string) =>
    screen.getByRole('checkbox', { name }).getAttribute('aria-checked');

describe('DomainPicker', () => {
    it('starts from what the caller asked for', () => {
        open(['tags']);
        expect(state('Presets')).toBe('false');
        expect(state('Custom tags')).toBe('true');
    });

    it('clicking a row adds it to the choice and takes it away again', () => {
        open(['tags']);
        fireEvent.click(screen.getByRole('checkbox', { name: 'Presets' }));
        expect(state('Presets')).toBe('true');
        fireEvent.click(screen.getByRole('checkbox', { name: 'Custom tags' }));
        expect(state('Custom tags')).toBe('false');
    });

    it('offers select-all until everything is selected, then it gives it all back', () => {
        open(['tags']);
        const button = screen.getByRole('button', { name: 'Select all' });
        fireEvent.click(button);
        expect(state('Presets')).toBe('true');
        expect(state('Custom tags')).toBe('true');
        // The button is the same one, and now it means the opposite.
        expect(screen.queryByRole('button', { name: 'Select all' })).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Deselect all' }));
        expect(state('Presets')).toBe('false');
        expect(state('Custom tags')).toBe('false');
    });

    it('hands back the chosen domains in the order it was given them', () => {
        const onConfirm = vi.fn();
        open(['presets', 'tags'], onConfirm);
        fireEvent.click(screen.getByRole('checkbox', { name: 'Presets' }));
        fireEvent.click(screen.getByRole('button', { name: 'OK' }));
        expect(onConfirm).toHaveBeenCalledWith(['tags']);
    });

    it('cannot be confirmed with nothing chosen', () => {
        open([]);
        expect(screen.getByRole('button', { name: 'OK' })).toBeDisabled();
    });
});
