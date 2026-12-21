// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity 0.8.30;

interface IUSDC {
    function decimals() external view returns (uint8);
    function balanceOf(address) external view returns (uint256);
    function transfer(address,uint256) external returns (bool);
    function transferFrom(address,address,uint256) external returns (bool);
}

/// Isolated Ethereum execution only. No administrator, redirect, payout route or upgrade key.
contract DueByteEscrow {
    IUSDC public immutable token;
    enum State { None, Offered, Approved, Bonded, Held, Reported, Disputed, Closed, Cancelled }
    struct Terms {
        bytes32 commitment;
        address payer;
        address recipient;
        address reviewer;
        uint128 principal;
        uint128 fee;
        uint64 fundBy;
        uint64 reviewBy;
    }
    struct Deal {
        Terms terms;
        State state;
        bytes32 report;
        uint128 award;
        uint8 votes;
        uint32 round;
        bytes32 replacement;
        uint8 consents;
    }
    mapping(bytes32 => Deal) private deals;
    mapping(bytes32 => mapping(address => bool)) public retired;
    bool private entered;
    event Transition(bytes32 indexed id, State state, uint32 round, bytes32 report, uint128 award);
    event Consent(bytes32 indexed id, address indexed actor, bytes32 proposal);
    event Replaced(bytes32 indexed id, address reviewer, bytes32 mandate, uint64 reviewBy);

    constructor(IUSDC asset) {
        require(block.chainid == 31337 && asset.decimals() == 6);
        token = asset;
    }
    modifier guard() {
        require(!entered && block.chainid == 31337);
        entered = true;
        _;
        entered = false;
    }
    function read(bytes32 id) external view returns (Deal memory) { return deals[id]; }
    function move(address from,address to,uint256 value) private {
        uint256 a = token.balanceOf(from);
        uint256 b = token.balanceOf(to);
        require(from == address(this) ? token.transfer(to,value) : token.transferFrom(from,to,value));
        require(token.balanceOf(to) == b + value && token.balanceOf(from) == a - value);
    }
    function change(bytes32 id, Deal storage d, State state) private {
        d.state = state;
        emit Transition(id,state,d.round,d.report,d.award);
    }
    function valid(address who) private view returns (bool) {
        return who != address(0) && who != address(this) && who != address(token);
    }
    function open(Terms calldata t) external guard returns (bytes32 id) {
        require(msg.sender == t.payer && valid(t.payer) && valid(t.recipient) && valid(t.reviewer));
        require(t.payer != t.recipient && t.payer != t.reviewer && t.recipient != t.reviewer);
        require(t.commitment != 0 && t.fee >= 2 && t.fee <= t.principal);
        require(block.timestamp < t.fundBy && t.fundBy < t.reviewBy);
        id = keccak256(abi.encode(block.chainid,address(this),address(token),t));
        Deal storage d = deals[id];
        require(d.state == State.None);
        d.terms = t;
        d.round = 1;
        change(id,d,State.Offered);
    }
    function approve(bytes32 id) external guard {
        Deal storage d = deals[id];
        require(d.state == State.Offered && msg.sender == d.terms.recipient && block.timestamp < d.terms.fundBy);
        change(id,d,State.Approved);
    }
    function bond(bytes32 id) external guard {
        Deal storage d = deals[id];
        require(d.state == State.Approved && msg.sender == d.terms.reviewer && block.timestamp < d.terms.fundBy);
        move(msg.sender,address(this),d.terms.fee/2);
        change(id,d,State.Bonded);
    }
    function cancelExpired(bytes32 id) external guard {
        Deal storage d = deals[id];
        require(d.state >= State.Offered && d.state <= State.Bonded && block.timestamp >= d.terms.fundBy);
        bool bonded = d.state == State.Bonded;
        change(id,d,State.Cancelled);
        if (bonded) move(address(this),d.terms.reviewer,d.terms.fee/2);
    }
    function fund(bytes32 id) external guard {
        Deal storage d = deals[id];
        Terms storage t = d.terms;
        require(d.state == State.Bonded && msg.sender == t.payer && block.timestamp < t.fundBy);
        move(t.payer,address(this),uint256(t.principal)+t.fee);
        move(address(this),t.reviewer,t.fee/2);
        change(id,d,State.Held);
    }
    function decide(bytes32 id,uint32 round,bytes32 report,uint128 award) external guard {
        Deal storage d = deals[id];
        require(d.state == State.Held && d.round == round && msg.sender == d.terms.reviewer);
        require(block.timestamp < d.terms.reviewBy && report != 0);
        d.report = report;
        require(award <= d.terms.principal);
        d.award = award;
        change(id,d,State.Reported);
    }
    function party(Deal storage d) private view returns (uint8) {
        if (msg.sender == d.terms.payer) return 1;
        require(msg.sender == d.terms.recipient);
        return 2;
    }
    function respond(bytes32 id,uint32 round,bytes32 report,uint128 award,bool agree) external guard {
        Deal storage d = deals[id];
        require(d.state == State.Reported && d.round == round && d.report == report && d.award == award);
        uint8 bit = party(d);
        if (!agree) {
            change(id,d,State.Disputed);
            return;
        }
        require(d.votes & bit == 0);
        d.votes |= bit;
        emit Consent(id,msg.sender,report);
        if (d.votes == 3) {
            Terms storage t = d.terms;
            change(id,d,State.Closed);
            if (award > 0) move(address(this),t.recipient,award);
            if (award < t.principal) move(address(this),t.payer,t.principal-award);
            // Completion instalment plus the returned bond equals the quoted fee.
            move(address(this),t.reviewer,t.fee);
        }
    }
    function recuse(bytes32 id,uint32 round) external guard {
        Deal storage d = deals[id];
        require(d.round == round && d.state == State.Held && msg.sender == d.terms.reviewer);
        change(id,d,State.Disputed);
    }
    function succession(bytes32 id,uint32 round,address next,bytes32 mandate,uint64 until) external guard {
        Deal storage d = deals[id];
        Terms storage t = d.terms;
        require(d.round == round && (d.state == State.Disputed ||
            ((d.state == State.Held || d.state == State.Reported) && block.timestamp >= t.reviewBy)));
        require(valid(next) && next != t.reviewer && next != t.payer && next != t.recipient && !retired[id][next]);
        require(mandate != 0 && until > block.timestamp && until <= block.timestamp + 400 days);
        bytes32 proposal = keccak256(abi.encode(id,round,next,mandate,until));
        if (msg.sender != next) {
            uint8 bit = party(d);
            if (d.replacement != proposal) {
                d.replacement = proposal;
                d.consents = 0;
            }
            require(d.consents & bit == 0);
            d.consents |= bit;
            emit Consent(id,msg.sender,proposal);
            return;
        }
        require(d.replacement == proposal && d.consents == 3);
        move(next,address(this),t.fee/2);
        // The retiring bond restores the previous advance.
        move(address(this),next,t.fee/2);
        retired[id][t.reviewer] = true;
        t.reviewer = next;
        t.reviewBy = until;
        d.round++;
        d.report = 0;
        d.votes = 0;
        d.award = 0;
        d.replacement = 0;
        d.consents = 0;
        change(id,d,State.Held);
        emit Replaced(id,next,mandate,until);
    }
}
