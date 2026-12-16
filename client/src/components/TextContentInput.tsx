import {
  useState,
  useEffect,
  type ChangeEvent,
  type FocusEvent,
  type TextareaHTMLAttributes,
} from 'react';
import useDebouncedCallback from '../hooks/useDebouncedCallback.ts';

export interface TextContentInputProps
  extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'> {
  value?: string;
  onChange: (value: string) => void;
}

export default function TextContentInput({
  value,
  onChange,
  onBlur,
  className = '',
  rows = 2,
  ...props
}: TextContentInputProps) {
  const [localValue, setLocalValue] = useState<string | undefined>(value);

  useEffect(() => {
    setLocalValue(value);
  }, [value]);

  const debouncedOnChange = useDebouncedCallback((newValue: string) => {
    onChange(newValue);
  }, 200);

  const handleChange = (e: ChangeEvent<HTMLTextAreaElement>) => {
    const newValue = e.target.value;
    setLocalValue(newValue);
    debouncedOnChange(newValue);
  };

  const handleBlur = (e: FocusEvent<HTMLTextAreaElement>) => {
    debouncedOnChange.flush();
    onBlur?.(e);
  };

  return (
    <textarea
      rows={rows}
      value={localValue}
      onChange={handleChange}
      onBlur={handleBlur}
      className={`resize-none overflow-y-auto ${className}`}
      {...props}
    />
  );
}
