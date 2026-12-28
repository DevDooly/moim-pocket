import { useEffect, useRef, useState } from 'react';
import { addressFilledMessage, arrivalSpot, searchDestination, type Destination } from '@/lib/destination-address';

type Fields = {
  place: string;
  address: string;
  choice?: Destination;
  loading?: boolean;
  message?: string;
  candidates?: { address: string; building: string }[];
};

export function useDestinationAddress() {
  const [fields, setFields] = useState<Fields>({ place: '', address: '' });
  const request = useRef<AbortController | null>(null);
  function stopRequest() {
    request.current?.abort();
    request.current = null;
  }
  useEffect(() => stopRequest, []);

  function cancel() {
    stopRequest();
    setFields(({ place, address }) => ({ place, address }));
  }

  function changePlace(place: string) {
    stopRequest();
    setFields({ place, address: fields.choice ? '' : fields.address });
  }

  function changeAddress(address: string) {
    stopRequest();
    const useAddress = !fields.place.trim() || fields.place === fields.address;
    setFields({ place: useAddress ? address : fields.place, address });
  }

  async function select(choice: Destination) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const selected = { place: choice.city + ' ' + choice.spot, address: '', choice };
    setFields({ ...selected, loading: true, message: '카카오맵에서 여행지 주소를 찾고 있어요…' });
    const timer = window.setTimeout(() => controller.abort(), 12000);
    try {
      const result = await searchDestination(choice, controller.signal);
      if (request.current !== controller) return;
      const message = result.address ? addressFilledMessage(arrivalSpot(choice), result.source)
        : result.candidates.length ? '주소를 하나로 정하기 어려워요. 도착할 장소를 골라 주세요.'
        : '일치하는 주소가 없어요. 여행지 주소를 다시 검색하거나 직접 입력해 주세요.';
      setFields({ ...selected, ...result, message });
    } catch {
      if (request.current === controller) {
        setFields({ ...selected, message: '주소를 불러오지 못했어요. 다시 조회하거나 직접 입력해 주세요.' });
      }
    } finally {
      window.clearTimeout(timer);
      if (request.current === controller) request.current = null;
    }
  }

  return { ...fields, select, cancel, changePlace, changeAddress };
}
