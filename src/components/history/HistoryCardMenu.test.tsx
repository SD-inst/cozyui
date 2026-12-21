import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HistoryCardMenu } from './HistoryCardMenu';
import { markEnum, TaskResult } from './db';

const output: TaskResult = {
    id: 42,
    timestamp: 1,
    duration: 1000,
    url: 'audio.mp3',
    type: 'audio',
    node_id: '1',
    mark: markEnum.NONE,
    params: '{}',
};

describe('HistoryCardMenu', () => {
    it('gives the icon-only menu button a stable name and tooltip', async () => {
        render(<HistoryCardMenu output={output} />);
        const button = screen.getByRole('button', {
            name: 'History actions for result 42',
        });
        expect(button).toBeInTheDocument();

        fireEvent.mouseOver(button);
        expect(await screen.findByRole('tooltip')).toHaveTextContent(
            'History actions for result 42',
        );
    });
});
