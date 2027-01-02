import { sort, sortTags, parseString } from '../../../../src/store/storeHelper.js'
import Task from '../../../../src/models/task.js'

import { loadICS } from '../../../assets/loadAsset.js'

import { describe, expect, it } from 'vitest'

const vCalendarNames = [
	'vcalendars/vcalendar-due-2019',
	'vcalendars/vcalendar-due-2018',
	'vcalendars/vcalendar-due-undefined',
	'vcalendars/vcalendar-due-2015',
]

const tasks = vCalendarNames.map((vCalendar) => { return new Task(loadICS(vCalendar)) })

describe('storeHelper - sort', () => {
	'use strict'

	it('Tests descending sort by due date.', () => {
		const clonedTasks = tasks.slice(0)
		const expectedTasks = [tasks[3], tasks[1], tasks[0], tasks[2]]
		const receivedTasks = sort(clonedTasks, 'due', 0)
		expect(receivedTasks).toEqual(expectedTasks)
	})

	it('Tests ascending sort by due date.', () => {
		const clonedTasks = tasks.slice(0)
		const expectedTasks = [tasks[2], tasks[0], tasks[1], tasks[3]]
		const receivedTasks = sort(clonedTasks, 'due', 1)
		expect(receivedTasks).toEqual(expectedTasks)
	})

	it('Tests descending sort by tags', () => {
		const clonedTasks = tasks.slice(0)

		clonedTasks[0].tags = ['B', 'C']
		clonedTasks[1].tags = ['A', 'D']
		clonedTasks[2].tags = []
		clonedTasks[3].tags = ['B']

		const expectedOrder = [clonedTasks[2], clonedTasks[1], clonedTasks[3], clonedTasks[0]]
		const receivedTasks = sort(clonedTasks.slice(), 'tags', 0)

		expect(receivedTasks).toEqual(expectedOrder)
		expect(receivedTasks[0].tags).toHaveLength(0)
		expect(receivedTasks[1].tags[0]).toBe('A')
		expect(receivedTasks[2].tags[0]).toBe('B')
		expect(receivedTasks[3].tags[0]).toBe('B')
		expect(receivedTasks[3].tags[1]).toBe('C')
		expect(receivedTasks[3].tags).toHaveLength(2)
	})
})

describe('storeHelper - sortTags', () => {
	'use strict'

	it('sorts tags alphabetically, ignoring the case', () => {
		expect(sortTags(['work', 'Home', 'errands', 'Zoo', 'äpfel'])).toEqual(['äpfel', 'errands', 'Home', 'work', 'Zoo'])
	})

	it('does not change the original array', () => {
		const tags = ['b', 'a']
		expect(sortTags(tags)).toEqual(['a', 'b'])
		expect(tags).toEqual(['b', 'a'])
	})

	it('sorting tasks by tags keeps the stored order of the tags', () => {
		const clonedTasks = tasks.slice(0, 2)
		clonedTasks[0].tags = ['C', 'B']
		clonedTasks[1].tags = ['D', 'A']

		const receivedTasks = sort(clonedTasks.slice(), 'tags', 0)

		expect(receivedTasks).toEqual([clonedTasks[1], clonedTasks[0]])
		expect(clonedTasks[0].tags).toEqual(['C', 'B'])
		expect(clonedTasks[1].tags).toEqual(['D', 'A'])
	})
})

describe('storeHelper - parseString', () => {
	'use strict'

	it('returns the whole summary if no delimiters are present', () => {
		const summary = 'plain summary without special delimiters'
		const result = parseString(summary)
		expect(result).toEqual({ summary, tags: [] })
	})

	it('returns the summary and single tag found', () => {
		const summary = 'summary and #tag'
		const result = parseString(summary)
		expect(result).toEqual({ summary: 'summary and', tags: ['tag'] })
	})

	it('returns the summary and multiple tags found', () => {
		const summary = 'summary and #tag1 #tag2'
		const result = parseString(summary)
		expect(result).toEqual({ summary: 'summary and', tags: ['tag1', 'tag2'] })
	})

	it('returns the summary and multiple tags found in varying order', () => {
		const summary = '#tag1 summary and #tag2 #tag3 more summary #tag4'
		const result = parseString(summary)
		expect(result).toEqual({ summary: 'summary and more summary', tags: ['tag1', 'tag2', 'tag3', 'tag4'] })
	})
})
