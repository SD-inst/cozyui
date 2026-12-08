import Papa from 'papaparse';
import { useEffect } from 'react';
import { buildTagIndex } from '../../utils/tagIndex';
import { db, Tags } from '../history/db';

export const TagLoader = () => {
    useEffect(() => {
        db.tags.count().then((c) => {
            if (c) {
                return;
            }
            Papa.parse<string[]>('tags/danbooru.csv', {
                download: true,
                complete: (r) => {
                    if (r.errors.length) {
                        console.log(r.errors);
                        return;
                    }
                    db.tags.bulkAdd(
                        r.data.map((line) => {
                            if (!line[0]) {
                                return {} as Tags;
                            }
                            const alias = line[3] ? line[3].split(',') : [];
                            const result: Tags = {
                                name: line[0],
                                color: parseInt(line[1]),
                                score: parseInt(line[2]),
                                alias,
                                index: buildTagIndex(line[0], alias),
                            };
                            return result;
                        })
                    );
                },
            });
        });
    }, []);
    return null;
};
