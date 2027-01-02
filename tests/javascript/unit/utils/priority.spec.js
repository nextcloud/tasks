import { describe, expect, it } from 'vitest'
import { priorityClass, priorityString } from '../../../../src/utils/priority.js'

describe('utils/priority', () => {
	'use strict'

	it.each([
		[0, null, 'No priority assigned'],
		[1, 'priority--high', 'Priority 1: high'],
		[4, 'priority--high', 'Priority 4: high'],
		[5, 'priority--medium', 'Priority 5: medium'],
		[6, 'priority--low', 'Priority 6: low'],
		[9, 'priority--low', 'Priority 9: low'],
	])('returns the class and the description of priority %i', (priority, expectedClass, expectedString) => {
		expect(priorityClass(priority)).toBe(expectedClass)
		expect(priorityString(priority)).toBe(expectedString)
	})
})
