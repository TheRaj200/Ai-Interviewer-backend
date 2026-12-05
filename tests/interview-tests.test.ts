import {describe,it,expect} from 'vitest';
import {validTestCases} from '../src/modules/ai/generation.js';
const samples=[{input:'1',expected:'2'},{input:'2',expected:'4'}];
const hidden=[{input:'3',expected:'6'},{input:'4',expected:'8'},{input:'5',expected:'10'}];
describe('Generated test cases',()=>{
 it('accepts distinct JSON cases',()=>expect(validTestCases(samples,hidden)).toBe(true));
 it('rejects invalid JSON',()=>expect(validTestCases(samples,[...hidden.slice(0,2),{input:'undefined',expected:'0'}])).toBe(false));
 it('rejects duplicate public and hidden inputs',()=>expect(validTestCases(samples,[...hidden.slice(0,2),{input:' 1 ',expected:'2'}])).toBe(false));
 it('rejects overflow and unsafe integer inputs',()=>{expect(validTestCases(samples,[...hidden.slice(0,2),{input:'1e999',expected:'0'}])).toBe(false);expect(validTestCases(samples,[...hidden.slice(0,2),{input:'9007199254740993',expected:'0'}])).toBe(false);});
 it('rejects missing hidden cases',()=>expect(validTestCases(samples,[])).toBe(false));
});
