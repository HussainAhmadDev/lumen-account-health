import type { Account } from "../../shared/src/types.ts";

type Props = {
  accounts: Account[];
  currentAccountId: number;
  headOfficeId: number;
  onOpen: (accountId: number) => void;
};

const dateFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

function formatDay(date: string): string {
  return dateFormatter.format(new Date(`${date}T00:00:00Z`));
}

export function ChainMembers({ accounts, currentAccountId, headOfficeId, onOpen }: Props) {
  return (
    <section className="chain-section">
      <div className="chain-section-heading">
        <div>
          <h2>Chain structure</h2>
          <p className="muted">
            {accounts.length} locations share this chain's health result. Select a location to view its own orders and menu.
          </p>
        </div>
        <span className="tag">Shared health</span>
      </div>
      <div className="chain-members">
        {accounts.map((account) => {
          const isHeadOffice = account.id === headOfficeId;
          const isCurrent = account.id === currentAccountId;
          return (
            <article className={`chain-member${isCurrent ? " current" : ""}`} key={account.id}>
              <div className="chain-member-main">
                <span className="chain-member-role">{isHeadOffice ? "Head office" : "Branch"}</span>
                <strong>{account.name}</strong>
                <span className="muted">{account.city} · Opened {formatDay(account.openedOn)}</span>
              </div>
              {isCurrent ? (
                <span className="current-location">Currently viewing</span>
              ) : (
                <button type="button" className="ghost" onClick={() => onOpen(account.id)}>
                  View details
                </button>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
