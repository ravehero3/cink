'use client';

import { useState, useEffect, useRef } from 'react';
import { useSearchBarStore } from '@/lib/search-bar-store';
import Link from 'next/link';
import { isMadeToOrderProduct } from '@/lib/made-to-order';

interface SearchResult {
  id: string;
  name: string;
  slug: string;
  price: number;
  category: string;
  images: string[];
  isMadeToOrder?: boolean;
}

export default function SearchBar() {
  const { isVisible, setVisible, setShowSearchIcon } = useSearchBarStore();
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const searchTimeout = useRef<NodeJS.Timeout>();
  const inputRef = useRef<HTMLInputElement>(null);

  // Auto-focus when search bar becomes visible
  useEffect(() => {
    if (isVisible && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isVisible]);

  // Scroll detection
  useEffect(() => {
    let lastScrollY = window.scrollY;
    
    const handleScroll = () => {
      const currentScrollY = window.scrollY;
      
      if (currentScrollY > lastScrollY && currentScrollY > 100) {
        // Scrolling down
        setVisible(false);
        setShowSearchIcon(true);
      } else if (currentScrollY < lastScrollY) {
        // Scrolling up
        setVisible(true);
        setShowSearchIcon(false);
      }
      
      lastScrollY = currentScrollY;
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [setVisible, setShowSearchIcon]);

  // Search functionality
  useEffect(() => {
    if (searchTimeout.current) {
      clearTimeout(searchTimeout.current);
    }

    if (searchQuery.trim().length === 0) {
      setSearchResults([]);
      return;
    }

    setIsLoading(true);

    searchTimeout.current = setTimeout(async () => {
      try {
        const response = await fetch(`/api/products?search=${encodeURIComponent(searchQuery)}&limit=5`);
        const data = await response.json();
        setSearchResults(data.products || []);
      } catch (error) {
        console.error('Search error:', error);
        setSearchResults([]);
      } finally {
        setIsLoading(false);
      }
    }, 300);

    return () => {
      if (searchTimeout.current) {
        clearTimeout(searchTimeout.current);
      }
    };
  }, [searchQuery]);

  const handleResultClick = () => {
    setSearchQuery('');
    setSearchResults([]);
  };

  if (!isVisible) {
    return null;
  }

  return (
    <div className="fixed top-header left-0 right-0 z-20 bg-white border-b border-black">
      <div className="h-header flex items-center" style={{ paddingLeft: '12px', paddingRight: '12px' }}>
        <svg style={{ width: '17px', height: '17px' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
        </svg>
        <input
          ref={inputRef}
          type="text"
          placeholder="CO PRÁVĚ HLEDÁTE?"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="flex-1 bg-transparent border-none outline-none placeholder:text-black placeholder:uppercase"
          style={{ 
            marginLeft: '12px',
            fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
            fontSize: '12px',
            fontWeight: 400,
            letterSpacing: '0.42px',
            lineHeight: '16.1px'
          }}
        />
      </div>

      {/* Search Results */}
      {searchQuery.trim().length > 0 && (
        <div className="bg-white max-h-96 overflow-y-auto" style={{ borderBottom: '1px solid #000' }}>
          {isLoading ? (
            <div className="p-6 text-center text-sm">Hledání...</div>
          ) : searchResults.length > 0 ? (
            <>
              {searchResults.map((result) => (
                <Link
                  key={result.id}
                  href={`/produkty/${result.slug}`}
                  onClick={handleResultClick}
                  className="block p-4 border-t border-black hover:bg-gray-100 transition-colors"
                >
                  <div className="flex items-center gap-4">
                    {result.images && result.images.length > 0 && (
                      <div className="flex-shrink-0" style={{ width: '48px', height: '48px' }}>
                        <img
                          src={result.images[0]}
                          alt={result.name}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-bold uppercase truncate">{result.name}</div>
                      <div className="flex items-center gap-2 mt-1">
                        <span className="text-xs uppercase">{result.category}</span>
                        {isMadeToOrderProduct(result) && (
                          <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 border border-black bg-white text-black">
                            NA OBJEDNÁVKU
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="text-sm flex-shrink-0">{result.price} Kč</div>
                  </div>
                </Link>
              ))}
            </>
          ) : (
            <div className="p-6 text-center text-sm">Žádné výsledky</div>
          )}
        </div>
      )}
    </div>
  );
}
