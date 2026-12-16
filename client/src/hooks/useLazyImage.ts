import { useState, useEffect, useRef, type RefObject } from 'react';

export interface LazyImageOptions {
  rootMargin?: string;
  threshold?: number | number[];
}

export interface LazyImageState<T extends HTMLElement = HTMLDivElement> {
  imgRef: RefObject<T>;
  isLoaded: boolean;
  isVisible: boolean;
}

export default function useLazyImage<T extends HTMLElement = HTMLDivElement>(
  src: string | null | undefined,
  options: LazyImageOptions = {},
): LazyImageState<T> {
  const { rootMargin = '100px', threshold = 0.01 } = options;
  const [isLoaded, setIsLoaded] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const imgRef = useRef<T>(null);

  useEffect(() => {
    if (!src) return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setIsVisible(true);
            observer.disconnect();
          }
        });
      },
      { rootMargin, threshold }
    );

    if (imgRef.current) {
      observer.observe(imgRef.current);
    }

    return () => observer.disconnect();
  }, [src, rootMargin, threshold]);

  useEffect(() => {
    if (!isVisible || !src) return;

    const img = new Image();
    img.onload = () => setIsLoaded(true);
    img.onerror = () => setIsLoaded(true);
    img.src = src;
  }, [isVisible, src]);

  return { imgRef, isLoaded, isVisible };
}
