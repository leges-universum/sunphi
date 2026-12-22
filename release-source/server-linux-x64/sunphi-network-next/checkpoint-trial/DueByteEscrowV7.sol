// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity 0.8.30;

// Single-stage isolated execution. No admin, arbitrary beneficiary or public deployment.
interface Asset {
    function allowance(address,address) external view returns(uint256);
    function balanceOf(address) external view returns(uint256);
}
contract DueByteEscrowV7 {
    struct Terms {
        bytes32 commitment;
        address payer;
        address recipient;
        address reviewer;
        address appeal;
        address delivery;
        uint128 principal;
        uint128 fee;
        uint128 exitAward;
        uint64 fundBy;
        uint64 due;
        uint64 reviewBy;
        uint64 window;
    }
    enum Phase { Empty, Held, Reported, Disputed, Allocated }
    struct Deal {
        Terms terms;
        Phase phase;
        uint32 round;
        bytes32 report;
        uint128 award;
        uint64 deadline;
        uint8 feeOutcome; // 1 full, 2 advance only, missed overrides both
        bool missed;
    }
    mapping(bytes32=>Deal) private deals;
    mapping(bytes32=>mapping(address=>uint256)) public owed;
    address public immutable token;
    bytes32 private immutable domain;
    bool private busy;
    event Funded(bytes32 indexed id,bytes32 commitment);
    event Report(bytes32 indexed id,uint32 round,bytes32 report,uint128 award);
    event Dispute(bytes32 indexed id,uint32 round,uint64 until,bool missed);
    event Replaced(bytes32 indexed id,uint32 round,address reviewer,bytes32 mandate);
    event Allocated(bytes32 indexed id,uint32 round,uint128 award,bool missed);
    event Paid(bytes32 indexed id,uint32 round,address beneficiary,uint256 amount);

    constructor(address asset) {
        require(block.chainid>=31338 && block.chainid<=31344 && asset.code.length>0);
        token=asset;
        domain=keccak256(abi.encode(keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
            keccak256("DueByte Escrow"),keccak256("7"),block.chainid,address(this)));
    }
    modifier guard() {require(!busy);busy=true;_;busy=false;}
    function read(bytes32 id) external view returns(Deal memory){return deals[id];}
    function scheduleId(Terms calldata t) public view returns(bytes32){
        return keccak256(abi.encode(block.chainid,address(this),token,t));
    }
    function move(address from,address to,uint256 n) private {
        if(n==0)return;
        Asset a=Asset(token);
        uint256 beforeFrom=a.balanceOf(from);
        uint256 beforeTo=a.balanceOf(to);
        if(from!=address(this))require(a.allowance(from,address(this))==n);
        (bool ok,bytes memory result)=token.call(from==address(this)?
            abi.encodeWithSignature("transfer(address,uint256)",to,n):
            abi.encodeWithSignature("transferFrom(address,address,uint256)",from,to,n));
        require(ok&&(result.length==0||abi.decode(result,(bool))));
        require(beforeFrom==a.balanceOf(from)+n&&a.balanceOf(to)==beforeTo+n);
    }
    function consent(bytes32 id,uint32 round,address who,uint8 role,bytes32 mandate,uint64 expires,bytes calldata sig) private view {
        require(who!=address(0)&&who!=token&&who!=address(this)&&sig.length==65&&block.timestamp<expires);
        bytes32 message=keccak256(abi.encode(keccak256("Appointment(bytes32 agreement,uint32 round,address account,uint8 role,bytes32 mandate,uint64 expires)"),
            id,round,who,role,mandate,expires));
        bytes32 s=bytes32(sig[32:64]);
        require(uint256(s)<=0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0);
        require(ecrecover(keccak256(abi.encodePacked(hex"1901",domain,message)),uint8(sig[64]),bytes32(sig[:32]),s)==who);
    }
    function fund(Terms calldata t,bytes[3] calldata proofs) external guard {
        bytes32 id=scheduleId(t);
        Deal storage d=deals[id];
        require(d.phase==Phase.Empty&&t.payer==msg.sender&&t.commitment!=0);
        require(t.principal>0&&t.fee<=t.principal&&t.fee!=1&&t.exitAward<=t.principal);
        require(t.fundBy<t.due && t.reviewBy>=t.due+1 days && t.reviewBy<=t.fundBy+730 days);
        require(t.window>=1 days && t.window<=30 days && t.fee>=2);
        address[5] memory roles=[t.payer,t.recipient,t.reviewer,t.appeal,t.delivery];
        for(uint i=0;i<roles.length;i++){
            require(roles[i]!=address(0)&&roles[i]!=address(this)&&roles[i]!=token);
            for(uint j=0;j<i;j++)require(roles[i]!=roles[j]);
        }
        require(t.payer!=t.recipient&&t.reviewer!=t.payer&&t.reviewer!=t.recipient);
        consent(id,1,t.payer,50,t.commitment,t.fundBy,proofs[0]);
        consent(id,1,t.recipient,51,t.commitment,t.fundBy,proofs[1]);
        consent(id,1,t.reviewer,52,t.commitment,t.fundBy,proofs[2]);
        d.terms=t;d.round=1;d.phase=Phase.Held;d.deadline=t.reviewBy;
        move(t.payer,address(this),uint256(t.principal)+t.fee);
        move(t.reviewer,address(this),t.fee/2);
        move(address(this),t.reviewer,t.fee/2);
        emit Funded(id,t.commitment);
    }
    // The delivery service only attests availability of the two private copies.
    event Delivered(bytes32 indexed id,uint32 round,bytes32 copies);
    event Challenged(bytes32 indexed id,uint32 round,address party,bytes32 reasons);
    event Reviewed(bytes32 indexed id,uint32 round,bytes32 finding,uint128 award);
    function decide(bytes32 id,uint32 round,bytes32 report,uint128 award,bool lateDelivery,
                    bytes32 copies,bytes calldata receipt) external guard {
        Deal storage d=deals[id];
        require(d.phase==Phase.Held&&round==d.round&&msg.sender==d.terms.reviewer&&block.timestamp<d.deadline);
        require(report!=0&&award<=d.terms.principal&&(!lateDelivery||block.timestamp>d.terms.due));
        require(copies!=0);
        bytes32 bound=keccak256(abi.encode(report,award,lateDelivery,copies));
        consent(id,round,d.terms.delivery,56,bound,d.deadline,receipt);
        emit Delivered(id,round,copies);
        d.phase=Phase.Reported;d.report=report;d.award=award;d.deadline=uint64(block.timestamp)+d.terms.window;
        emit Report(id,round,report,award);
    }
    function objectTo(bytes32 id,uint32 round,bytes32 report,bytes32 reasons) external guard {
        Deal storage d=deals[id];
        require(d.phase==Phase.Reported&&round==d.round&&block.timestamp<d.deadline);
        require(report==d.report&&reasons!=0&&(msg.sender==d.terms.payer||msg.sender==d.terms.recipient));
        emit Challenged(id,round,msg.sender,reasons);
        dispute(id,d);
    }
    function rule(bytes32 id,uint32 round,bytes32 report,bytes32 finding,uint128 award) external guard {
        Deal storage d=deals[id];
        require(d.phase==Phase.Disputed&&!d.missed&&round==d.round&&block.timestamp<d.deadline);
        require(msg.sender==d.terms.appeal&&report==d.report&&finding!=0&&award<=d.terms.principal);
        emit Reviewed(id,round,finding,award);
        // An overturned decision forfeits the completion fee. The advance is earned.
        d.feeOutcome=award==d.award?1:2;
        allocate(id,d,award);
    }
    function dispute(bytes32 id,Deal storage d) private {
        d.missed=d.phase==Phase.Held;
        // Late escalation must never extend the replacement window.
        uint64 start=d.missed&&d.deadline<block.timestamp?d.deadline:uint64(block.timestamp);
        d.phase=Phase.Disputed;d.deadline=start+28 days;
        emit Dispute(id,d.round,d.deadline,d.missed);
    }
    function escalate(bytes32 id,uint32 round) external guard {
        Deal storage d=deals[id];
        require(d.round==round&&d.phase==Phase.Held);
        require(block.timestamp>=d.deadline||(d.phase==Phase.Held&&msg.sender==d.terms.reviewer));
        dispute(id,d);
    }
    function replace(bytes32 id,address next,bytes32 mandate,uint64 until,bytes[3] calldata sigs) external guard {
        Deal storage d=deals[id];Terms storage t=d.terms;
        require(d.phase==Phase.Disputed&&d.missed&&block.timestamp<d.deadline&&d.round==1);
        require(until>=t.reviewBy);
        require(next!=t.appeal&&next!=t.delivery&&until>=t.due+1 days&&until>=block.timestamp+1 days);
        require(next!=t.reviewer&&next!=t.payer&&next!=t.recipient&&mandate!=0&&until<=(block.timestamp>t.reviewBy?block.timestamp:t.reviewBy)+30 days);
        d.round++;
        bytes32 bound=keccak256(abi.encode(mandate,next,t.reviewer,d.deadline));
        consent(id,d.round,t.payer,53,bound,until,sigs[0]);
        consent(id,d.round,t.recipient,54,bound,until,sigs[1]);
        consent(id,d.round,next,55,bound,until,sigs[2]);
        // Preserve the original review cutoff as a minimum for a no-service exit.
        t.reviewer=next;d.deadline=until;d.phase=Phase.Held;d.missed=false;
        move(next,address(this),t.fee/2);
        move(address(this),next,t.fee/2);
        emit Replaced(id,d.round,next,mandate);
    }
    function finish(bytes32 id,uint32 round) external guard {
        Deal storage d=deals[id];
        require(round==d.round&&block.timestamp>=d.deadline);
        if(d.phase==Phase.Reported){
            d.feeOutcome=1;
            allocate(id,d,d.award);
        }else{
            require(d.phase==Phase.Disputed);
            if(d.missed)require(block.timestamp>=d.terms.reviewBy);
            d.feeOutcome=2;
            allocate(id,d,d.terms.exitAward);
        }
    }
    function allocate(bytes32 id,Deal storage d,uint128 award) private {
        Terms storage t=d.terms;
        d.phase=Phase.Allocated;d.award=award;
        owed[id][t.recipient]=award;
        owed[id][t.payer]=t.principal-award;
        // The bond covers the advance on default. Otherwise return it with the completion fee.
        uint256 service=d.missed?0:(d.feeOutcome==1?t.fee:t.fee/2);
        owed[id][t.reviewer]=service;
        owed[id][t.payer]+=t.fee-service;
        emit Allocated(id,d.round,award,d.missed);
    }
    function claim(bytes32 id,address beneficiary) external guard {
        Deal storage d=deals[id];
        uint256 n=owed[id][beneficiary];
        require(d.phase==Phase.Allocated&&n>0);
        delete owed[id][beneficiary];
        move(address(this),beneficiary,n);
        emit Paid(id,d.round,beneficiary,n);
    }
}
